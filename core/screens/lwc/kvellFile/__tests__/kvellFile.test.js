// The Kvell file (docs/protocol/file.md): saved from one Kvell, read, opened in another, and checked.
// Salesforce is the in-memory door over invented centers.
import { saveFile, readFile, openFile, fileWork, FIELD_LIMITS, SALESFORCE_RULES, LISTS } from 'c/kvellFile';
import { toRecordFields } from 'c/kvellRecords';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { recordsOf } from 'kvell-test/asRecords';
import { exampleCenter } from 'kvell-test/centers/index';
import { programCenter } from 'kvell-test/testCenters';

const ID = 'a'.repeat(32);
const AT = { id: ID, savedAt: '2026-12-11T15:00:00.000Z' };
// The center's last ID number is kept with the door's state, never on a location (DATA-63).
const doorOf = (data) => memoryDoor(recordsOf(data), { me: 'u1', users: { u1: 'Dana', u2: 'Jordan' }, saved: { idLast: data.center?.lastIdNumber ?? 0 } });
const adapterOf = (door) => ({ ...door.file, apply: async (change) => door.apply(change) });
const copy = (x) => JSON.parse(JSON.stringify(x));

/** A center with something of every kind. */
function everything() {
    const data = programCenter({
        covers: [{ id: 'cv', teacherId: 't-ana', programId: 'p-gym', date: '2026-12-12', start: '09:00', end: '12:00' }],
        absences: [{ id: 'ab', teacherId: 't-ben', date: '2026-12-08', reason: 'Private reason', requestId: 'rq2' }],
        requests: [
            { id: 'rq2', teacherId: 't-ben', source: 'paste', reason: 'Sick', status: 'accepted', text: 'Out Tuesday', replacesId: 'rq1', added: '2026-12-02T10:00:00.000Z' },
            { id: 'rq1', teacherId: 't-ben', source: 'email', reason: 'Sick', status: 'replaced', text: 'Out Monday', added: '2026-12-01T10:00:00.000Z' }
        ],
        messages: [{ id: 'm1', teacherId: 't-ana', date: '2026-12-07', subject: 'Hi', body: 'Line one\nLine two', before: JSON.stringify([{ place: 'room', roomId: 'r-pre', start: '07:00', end: '09:00' }, { place: 'room', roomIds: ['p-gym', 'deleted'], start: '09:00', end: '10:00' }]), status: 'sent', channel: 'copy', kind: 'new', sentAt: '2026-12-07T10:00:00.000Z', sentBy: 'Dana' }],
        messageTemplates: [{ id: 'mt', name: 'Meeting', kind: 'own', body: 'Meeting {Day}', fields: ['Where'] }],
        words: { room: 'class' }
    });
    const room = data.rooms[0].id;
    data.overrides = [{ id: 'ov', roomId: room, date: '2026-12-07', start: '09:00', end: '10:00', note: 'Fine', by: 'Dana', byId: 'u1', at: '2026-12-06T10:00:00.000Z' }];
    data.center = { ...data.center, name: 'Example Center', timeZone: 'America/New_York', kvellEmail: 'kvell@example.invalid', setupDone: ['center', 'rooms'], draftsOff: true, specialDays: [{ id: 'sd', date: '2026-12-24', label: 'Closed', closed: true, skippedDates: [], roomIds: [room] }] };
    return data;
}

async function saved(data = everything()) {
    const door = doorOf(data);
    const location = door.records.centers[0].Id;
    return { door, location, file: await saveFile(adapterOf(door), location, AT) };
}

// Opening a file beside the center it came from makes its teachers new ID numbers, and says so (FILE-21): not what "clean" is about.
const clean = (report) => expect(report.problems.filter((p) => !/ is already held here, so /.test(p))).toEqual([]);

describe('saving a Kvell file', () => {
    test('FILE-1 MSG-61 a file holds every kind of record at the location, in the rules\' own names, with no vendor\'s ids or field names', async () => {
        const { file } = await saved();
        for (const [list, n] of Object.entries({ covers: 1, absences: 1, requests: 2, messages: 1, messageTemplates: 1, overrides: 1, specialDays: 1 })) expect([list, file.counts[list]]).toEqual([list, n]);
        expect(file).toMatchObject({ kvellFile: 1, id: ID, location: 'Example Center', records: { words: { room: 'class' } } });
        // SETUP-181: setting up marked finished travels with the center.
        expect(file.records.center.setupDone).toEqual(['center', 'rooms']);
        // MSG-61: drafting turned off travels with the center too.
        expect(file.records.center.draftsOff).toBe(true);
        expect(file.records.absences[0]).toEqual({ ref: 'absences-1', teacherId: expect.stringMatching(/^teachers-\d+$/), date: '2026-12-08', reason: 'Private reason', requestId: 'requests-1' });
        // A message's day as it was, which names its rooms, is in the file's names too.
        expect(JSON.parse(file.records.messages[0].before).map((s) => s.roomId ?? s.roomIds)).toEqual(['rooms-2', ['programs-1', 'gone']]);
        const text = JSON.stringify(file);
        expect(text).not.toMatch(/__c|__r|"Id"|"id":"(?!a{32})/);
        for (const id of ['t-ana', 'p-gym', 'rq1', 'kvell@example.invalid']) expect(text).not.toContain(id);
    });

    test('FILE-1 the history goes as its labels, with who and when, and nothing of what a change touched', async () => {
        const door = doorOf(everything());
        door.apply({ label: "Changed Ben's absence", area: 'Absences', action: 'Changed', seen: door.now(), steps: [{ op: 'update', o: 'Kvell_Absence__c', id: 'ab', fields: { Reason__c: 'Another private reason' } }] });
        door.wait(5000);
        const file = await saveFile(adapterOf(door), door.records.centers[0].Id, AT);
        expect(file.history).toEqual([{ at: expect.any(String), by: 'Dana', label: "Changed Ben's absence", area: 'Absences', action: 'Changed' }]);
    });

    test('FILE-2 a change saved by anyone while the file is being made makes it again, and one that never stops is said', async () => {
        const { door, location } = await saved();
        const adapter = adapterOf(door);
        let looks = 0;
        const busy = (times) => ({ ...adapter, look: async (l, since) => ({ now: door.now(), entries: since && ++looks <= times ? [{ id: 'e' }] : [] }) });
        expect((await saveFile(busy(1), location, AT)).counts.teachers).toBeGreaterThan(0);
        looks = 0;
        await expect(saveFile(busy(9), location, AT)).rejects.toThrow('Something changed here while the file was being made. Please try again.');
    });

    test('FILE-1 a long list is read in parts until there is no more', async () => {
        const { door, location } = await saved();
        const whole = adapterOf(door);
        const asked = [];
        const adapter = {
            ...whole,
            part: async (l, list, after) => {
                const { records } = await whole.part(l, list);
                const at = after ? records.findIndex((r) => r.Id === after) + 1 : 0;
                asked.push(list);
                return { records: records.slice(at, at + 2), more: records.length > at + 2 };
            }
        };
        const file = await saveFile(adapter, location, AT);
        expect(file.counts.usualBlocks).toBe(door.records.usualBlocks.length);
        expect(asked.filter((l) => l === 'usualBlocks').length).toBeGreaterThan(1);
    });

    test('FILE-3 nothing of another location is in it', async () => {
        const { door, location, file } = await saved();
        const { location: other } = await openFile(adapterOf(door), file, { name: 'Second Example', from: location });
        door.apply({ label: 'x', area: 'Teachers', action: 'Added', seen: door.now(), location: other, steps: [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Only Elsewhere', Role__c: 'Lead' } }] });
        door.wait(5000);
        const again = await saveFile(adapterOf(door), location, AT);
        expect([again.counts, JSON.stringify(again).includes('Only Elsewhere')]).toEqual([file.counts, false]);
    });
});

describe('FILE-4 reading a Kvell file', () => {
    const DAMAGED = 'That Kvell file is damaged. Please save a new one.';
    const broken = async (change) => {
        const file = copy((await saved()).file);
        change(file);
        return () => readFile(JSON.stringify(file));
    };

    test('one that isn\'t a Kvell file, or is from a newer Kvell, is refused in plain words', async () => {
        expect(() => readFile('not json')).toThrow("That isn't a Kvell file, or it is damaged.");
        for (const text of ['null', '[]', '{"rooms":[]}']) expect(() => readFile(text)).toThrow("That isn't a Kvell file.");
        expect(await broken((f) => (f.kvellFile = 2))).toThrow('That file is from a newer Kvell. Please update this Kvell first.');
    });

    test.each([
        ['a record missing', (f) => f.records.teachers.pop()],
        ['a list missing', (f) => delete f.records.covers],
        ['a name used twice', (f) => (f.records.teachers[1].ref = f.records.teachers[0].ref)],
        ['a record that isn\'t one', (f) => (f.records.teachers[0] = null)],
        ['a reference to nothing', (f) => (f.records.absences[0].teacherId = 'teachers-999')],
        ['an age group that isn\'t there', (f) => (f.records.rooms[0].ageGroupIds = ['ageGroups-999'])],
        ['no center', (f) => delete f.records.center],
        ['no id', (f) => delete f.id],
        ['an id that isn\'t one', (f) => (f.id = "x' OR 1")],
        ['no records', (f) => delete f.records]
    ])('%s is refused whole', async (name, change) => {
        expect(await broken(change)).toThrow(DAMAGED);
    });

    // FILE-4: every field the open writes is checked before anything is saved (follow-up 5). Each is a
    // made-up file, damaged by hand, that read whole before and stopped part way when opened. A name
    // is changed on message wording, which nothing names, so only the name itself is wrong.
    test.each([
        ['a name that isn\'t text', (f) => (f.records.teachers[0].name = 42)],
        ['a special day\'s label that isn\'t text', (f) => (f.records.specialDays[0].label = ['Closed'])],
        ['a location name that isn\'t text', (f) => (f.records.center.name = 7)],
        ['a request\'s text that isn\'t text', (f) => (f.records.requests[0].text = { words: 'Out' })],
        ['a request\'s sender that isn\'t text', (f) => (f.records.requests[0].from = 12)],
        ['a blank among a room\'s age groups', (f) => (f.records.rooms[0].ageGroupIds = [null])],
        ['an empty name among a special day\'s rooms', (f) => (f.records.specialDays[0].roomIds = [''])],
        ['a room\'s age group from another list', (f) => (f.records.rooms[0].ageGroupIds = [f.records.teachers[0].ref])],
        ['skipped dates that aren\'t a list', (f) => (f.records.specialDays[0].skippedDates = '2026-12-25')],
        ['a message wording\'s fields that aren\'t a list', (f) => (f.records.messageTemplates[0].fields = 'Where')],
        ['a time that isn\'t HH:MM', (f) => (f.records.covers[0].start = '9am')],
        ['a time out of the day', (f) => (f.records.overrides[0].end = '25:00')],
        ['the center\'s time that isn\'t HH:MM', (f) => (f.records.center.openTime = '7:30')],
        ['a date that isn\'t one', (f) => (f.records.absences[0].date = '2026-02-30')],
        ['a month that isn\'t one', (f) => (f.records.absences[0].date = '2026-13-01')],
        ['a day 0', (f) => (f.records.absences[0].date = '2026-12-00')],
        ['a day past the month', (f) => (f.records.absences[0].date = '2026-01-32')],
        ['a number that isn\'t one', (f) => (f.records.ageGroups[0].childrenPerTeacher = 'four')],
        ['a yes or no that isn\'t one', (f) => (f.records.rooms[0].active = 'yes')],
        ['the center\'s absence reasons that aren\'t a list', (f) => (f.records.center.absenceReasons = 'Sick')],
        ['the center\'s channels that aren\'t a list of text', (f) => (f.records.center.channels = [1])],
        ['the center\'s finished setup items that aren\'t a list', (f) => (f.records.center.setupDone = 'center')],
        ['drafting turned off that isn\'t a yes or no', (f) => (f.records.center.draftsOff = 'yes')],
        ['the center\'s open weekdays that aren\'t weekdays', (f) => (f.records.center.openWeekdays = [1, 'Funday'])],
        ['the center\'s words that aren\'t text', (f) => (f.records.words = { room: 3 })],
        ['the center\'s words that aren\'t a list of words', (f) => (f.records.words = ['class'])],
        ['a sent time that isn\'t one', (f) => (f.records.messages[0].sentAt = 'yesterday')],
        ['a sent time on a day that isn\'t one', (f) => (f.records.messages[0].sentAt = '2026-02-30T10:00:00Z')],
        ['a sent time without its seconds and zone', (f) => (f.records.messages[0].sentAt = '2026-12-07T10:00')],
        ['a sent time with an offset no place has', (f) => (f.records.messages[0].sentAt = '2026-12-07T10:00:00.000+1500')],
        // Salesforce's own limits (docs/data.md, "Field limits"), which it would refuse part way.
        ['a role that isn\'t one', (f) => (f.records.teachers[0].role = 'cook')],
        ['a name of 81 characters', (f) => (f.records.teachers[0].name = 'N'.repeat(81))],
        ['a note of 256 characters', (f) => (f.records.overrides[0].note = 'N'.repeat(256))],
        ['a mobile number of 41 characters', (f) => (f.records.teachers[0].mobile = '5'.repeat(41))],
        ['an ID number of 41 characters (DATA-63)', (f) => (f.records.teachers[0].employeeNumber = '7'.repeat(41))],
        ['children per teacher of 4 digits', (f) => (f.records.ageGroups[0].childrenPerTeacher = 1000)],
        ['a part of a number', (f) => (f.records.programs[0].staffNeeded = 1.5)],
        ['a message channel a message can\'t have', (f) => (f.records.messages[0].channel = 'outlook')],
        ['a channel that isn\'t one', (f) => (f.records.center.channels = ['fax'])],
        ['an email address that isn\'t one', (f) => (f.records.teachers[0].email = 'ana at example')],
        ['finished setup items longer than 255 characters together', (f) => (f.records.center.setupDone = Array(30).fill('rooms-done'))],
        ['a file id that isn\'t text', (f) => (f.id = 12345678)],
        ['a name used in two lists', (f) => (f.records.messageTemplates[0].ref = f.records.teachers[0].ref)],
        ['a name like one every object has', (f) => (f.records.messageTemplates[0].ref = 'constructor')],
        ['a name the center goes by', (f) => (f.records.messageTemplates[0].ref = 'center')],
        ['a name with a colon, as links are named', (f) => (f.records.messageTemplates[0].ref = 'rooms-1:ageGroups-1')]
    ])('FILE-4 %s is refused whole', async (name, change) => {
        expect(await broken(change)).toThrow(DAMAGED);
    });

    // FILE-4 (follow-up 11): what Salesforce requires of a record, and its own validation rules, are
    // checked before anything is saved too. Each case read whole before, and then stopped the open part
    // way on Salesforce, while this computer's door brought the record in as it was.
    const room = (f) => f.records.rooms[0].ref;
    const ageGroup = (f) => f.records.ageGroups[0].ref;
    test.each([
        ['an absence with no date', (f) => delete f.records.absences[0].date],
        ['an absence with no teacher', (f) => delete f.records.absences[0].teacherId],
        ['an absence with a start and no end', (f) => Object.assign(f.records.absences[0], { start: '09:00', end: null })],
        ['an absence ending before it starts', (f) => Object.assign(f.records.absences[0], { start: '10:00', end: '09:00' })],
        ['an absence time not on five minutes', (f) => Object.assign(f.records.absences[0], { start: '09:03', end: '10:00' })],
        ['a ratio of 0', (f) => (f.records.ageGroups[0].childrenPerTeacher = 0)],
        ['a nap-time ratio of 0', (f) => (f.records.ageGroups[0].napChildrenPerTeacher = 0)],
        ['an age group with no ratio', (f) => delete f.records.ageGroups[0].childrenPerTeacher],
        ['a room with no child count', (f) => delete f.records.rooms[0].childCount],
        ['a room with fewer than no children', (f) => (f.records.rooms[0].childCount = -1)],
        ['a room\'s nap with a start and no end', (f) => Object.assign(f.records.rooms[0], { napStart: '12:00', napEnd: null })],
        ['a room\'s nap ending before it starts', (f) => Object.assign(f.records.rooms[0], { napStart: '13:00', napEnd: '12:00' })],
        ['a room\'s nap not on five minutes', (f) => Object.assign(f.records.rooms[0], { napStart: '12:01', napEnd: '13:00' })],
        ['a room\'s hours not on five minutes', (f) => Object.assign(f.records.rooms[0], { openTime: '07:00', closeTime: '17:59' })],
        ['a room closing before it opens', (f) => Object.assign(f.records.rooms[0], { openTime: '09:00', closeTime: '08:00' })],
        ['a teacher with no role', (f) => delete f.records.teachers[0].role],
        ['a request with no source', (f) => delete f.records.requests[0].source],
        ['a request with no status', (f) => delete f.records.requests[0].status],
        ['a usual block with no kind', (f) => delete f.records.usualBlocks[0].kind],
        ['a usual block with no teacher', (f) => delete f.records.usualBlocks[0].teacherId],
        ['a usual block with no start', (f) => delete f.records.usualBlocks[0].start],
        ['a usual block ending when it starts', (f) => Object.assign(f.records.usualBlocks[0], { start: '09:00', end: '09:00' })],
        ['a usual block not on five minutes', (f) => Object.assign(f.records.usualBlocks[0], { start: '09:00', end: '09:58' })],
        ['a room block with no room', (f) => Object.assign(f.records.usualBlocks[0], { kind: 'room', roomId: null })],
        ['a break with a room', (f) => Object.assign(f.records.usualBlocks[0], { kind: 'break', roomId: room(f) })],
        ['a usual block until before it is from', (f) => Object.assign(f.records.usualBlocks[0], { effectiveFrom: '2026-12-10', effectiveUntil: '2026-12-09' })],
        ['a weekly block with no weekday', (f) => Object.assign(f.records.usualBlocks[0], { repeats: 'weekly', weekday: null })],
        ['a block with no repeat and no weekday', (f) => Object.assign(f.records.usualBlocks[0], { repeats: null, weekday: null })],
        ['a block on chosen dates with none', (f) => Object.assign(f.records.usualBlocks[0], { repeats: 'dates', dates: [] })],
        ['a special program with no start', (f) => delete f.records.programs[0].start],
        ['a special program ending before it starts', (f) => Object.assign(f.records.programs[0], { start: '12:00', end: '09:00' })],
        ['a special program not on five minutes', (f) => Object.assign(f.records.programs[0], { start: '09:00', end: '12:02' })],
        ['a special program with a room and a place', (f) => Object.assign(f.records.programs[0], { roomId: room(f), place: 'Gym' })],
        ['a special program with neither room nor place', (f) => Object.assign(f.records.programs[0], { roomId: null, place: '' })],
        ['a special program needing staff and an age group\'s ratio', (f) => Object.assign(f.records.programs[0], { staffNeeded: 2, ageGroupId: ageGroup(f), childCount: 10 })],
        ['a special program by ratio with no children', (f) => Object.assign(f.records.programs[0], { staffNeeded: null, ageGroupId: ageGroup(f), childCount: 0 })],
        ['a special program\'s day with no date', (f) => delete f.records.programDays[0].date],
        ['a special program\'s day with no program', (f) => delete f.records.programDays[0].programId],
        ['a special program\'s day ending before it starts', (f) => Object.assign(f.records.programDays[0], { start: '12:00', end: '11:00' })],
        ['a special program\'s day not on five minutes', (f) => Object.assign(f.records.programDays[0], { start: '09:07', end: '11:00' })],
        ['a special program\'s day repeating until its own date', (f) => (f.records.programDays[0].repeatUntil = f.records.programDays[0].date)],
        ['a cover with no date', (f) => delete f.records.covers[0].date],
        ['a cover with no teacher', (f) => delete f.records.covers[0].teacherId],
        ['a cover with no end', (f) => delete f.records.covers[0].end],
        ['a cover with neither room nor program', (f) => Object.assign(f.records.covers[0], { roomId: null, programId: null })],
        ['a cover with a room and a program', (f) => (f.records.covers[0].roomId = room(f))],
        ['a cover ending before it starts', (f) => Object.assign(f.records.covers[0], { start: '12:00', end: '09:00' })],
        ['a cover not on five minutes', (f) => Object.assign(f.records.covers[0], { start: '09:00', end: '11:11' })],
        ['a special day with no date', (f) => delete f.records.specialDays[0].date],
        ['a closed special day with hours', (f) => Object.assign(f.records.specialDays[0], { closed: true, openTime: '09:00', closeTime: '12:00' })],
        ['an open special day with no hours', (f) => Object.assign(f.records.specialDays[0], { closed: false, openTime: null, closeTime: null })],
        ['a special day closing before it opens', (f) => Object.assign(f.records.specialDays[0], { closed: false, openTime: '12:00', closeTime: '09:00' })],
        ['a special day\'s hours not on five minutes', (f) => Object.assign(f.records.specialDays[0], { closed: false, openTime: '09:00', closeTime: '12:04' })],
        ['a special day repeating until before its date', (f) => (f.records.specialDays[0].repeatUntil = '2026-12-01')],
        ['a room marked fine with no date', (f) => delete f.records.overrides[0].date],
        ['a room marked fine with no room', (f) => delete f.records.overrides[0].roomId],
        ['a room marked fine with no start', (f) => delete f.records.overrides[0].start],
        ['a room marked fine ending before it starts', (f) => Object.assign(f.records.overrides[0], { start: '10:00', end: '09:00' })],
        ['a room marked fine not on five minutes', (f) => Object.assign(f.records.overrides[0], { start: '09:00', end: '09:31' })],
        ['a message with no status', (f) => delete f.records.messages[0].status],
        ['a message with no teacher', (f) => delete f.records.messages[0].teacherId],
        ['the center closing when it opens', (f) => Object.assign(f.records.center, { openTime: '09:00', closeTime: '09:00' })],
        ['the center\'s hours not on five minutes', (f) => Object.assign(f.records.center, { openTime: '07:02', closeTime: '18:00' })],
        // Salesforce trims a text's spaces, tabs and line breaks as it saves (tried on the org): text of nothing else is blank.
        ['a special program\'s place of spaces only, and no room', (f) => Object.assign(f.records.programs[0], { roomId: null, place: ' \t\n ' })],
        ['the center\'s time zone of spaces only', (f) => (f.records.center.timeZone = '   ')]
    ])('FILE-4 %s, which Salesforce refuses, is refused whole', async (name, change) => {
        expect(await broken(change)).toThrow(DAMAGED);
    });

    test('FILE-4 what Salesforce\'s objects require is the check\'s: each required field and validation rule of a record a file brings in', () => {
        const fs = require('fs');
        const path = require('path');
        const objects = path.join(__dirname, '../../../../../salesforce/force-app/main/default/objects');
        const KIND = { center: 'center', ageGroups: 'ageGroup', rooms: 'room', teachers: 'teacher', requests: 'request', usualBlocks: 'usualBlock', absences: 'absence', programs: 'program', programDays: 'programDay', covers: 'cover', specialDays: 'specialDay', overrides: 'override', messages: 'message', messageTemplates: 'messageTemplate', calendarEvents: 'calendarEvent' };
        for (const [list, kind] of Object.entries(KIND)) {
            const { apiName } = toRecordFields(kind, {});
            const { needs = [], rules = {} } = SALESFORCE_RULES[list] ?? {};
            const folder = path.join(objects, apiName, 'validationRules');
            const named = fs.existsSync(folder) ? fs.readdirSync(folder).map((f) => f.replace('.validationRule-meta.xml', '')) : [];
            expect([apiName, Object.keys(rules).sort()]).toEqual([apiName, named.sort()]);
            // A record's location is the door's to set (Center__c), never the file's.
            const required = fs.readdirSync(path.join(objects, apiName, 'fields'))
                .filter((file) => /<required>true<\/required>|<type>MasterDetail<\/type>/.test(fs.readFileSync(path.join(objects, apiName, 'fields', file), 'utf8')))
                .map((file) => file.replace('.field-meta.xml', ''))
                .filter((name) => name !== 'Center__c');
            const written = needs.map((field) => Object.keys(toRecordFields(kind, { [field]: null }).fields)[0]);
            expect([apiName, [...written].sort()]).toEqual([apiName, required.sort()]);
        }
    });

    test('DATA-68 FILE-4 a teacher\'s first day is kept through a file and read back, and refused on or after the day they are inactive from', async () => {
        const withDays = (firstDay, inactiveFrom) => (f) => Object.assign(f.records.teachers[0], { firstDay, inactiveFrom });
        const file = copy((await saved()).file);
        withDays('2027-01-04', '2027-06-01')(file);
        expect(readFile(JSON.stringify(file)).records.teachers[0]).toMatchObject({ firstDay: '2027-01-04', inactiveFrom: '2027-06-01' });
        expect(await broken(withDays('2027-01-04', '2027-01-04'))).toThrow(DAMAGED);
        expect(await broken(withDays('2027-01-05', '2027-01-04'))).toThrow(DAMAGED);
        expect(await broken(withDays('soon', null))).toThrow(DAMAGED);
    });

    test('FILE-4 a name\'s length is counted as Salesforce counts it: 40 emoji fit, 41 don\'t (confirmed on the org)', async () => {
        const smile = String.fromCodePoint(0x1f600);
        expect(await broken((f) => (f.records.teachers[0].name = smile.repeat(41)))).toThrow(DAMAGED);
        const file = copy((await saved()).file);
        file.records.teachers[0].name = smile.repeat(40);
        file.records.absences[0].reason = `${'a'.repeat(78)}${smile}`;
        const read = readFile(JSON.stringify(file));
        expect([read.records.teachers[0].name === smile.repeat(40), read.records.absences[0].reason.endsWith(smile)]).toEqual([true, true]);
    });

    // As the org was found to keep them: Salesforce takes each of these (a dry run, follow-up 11).
    test.each(['a..b@example.org', 'a.@example.org', '-a@example.org', 'a@b.c', 'a@example.123', 'a@example.c1', 'a@123.45.67.89', 'a@xn--4ca.org', `${'x'.repeat(65)}@example.org`, `a@${'x'.repeat(64)}.org`, 'a@ex--ample.org'])(
        'FILE-4 a teacher\'s email Salesforce takes reads: %s',
        async (email) => {
            const file = copy((await saved()).file);
            file.records.teachers[0].email = email;
            expect(readFile(JSON.stringify(file)).records.teachers[0].email).toBe(email);
        }
    );

    // And refuses.
    test.each(['a@localhost', '.a@example.org', 'a@-example.org', 'a@example-.org', 'a@example..org', 'a@example.org.', 'a@exa_mple.org', 'a@[1.2.3.4]', 'a b@example.org', 'a,b@example.org', 'a@@example.org', 'ä@example.org'])(
        'FILE-4 a teacher\'s email Salesforce refuses is refused whole: %s',
        async (email) => {
            expect(await broken((f) => (f.records.teachers[0].email = email))).toThrow(DAMAGED);
        }
    );

    test('FILE-4 a special program with a room and a place of spaces only reads: Salesforce saves that place as none', async () => {
        const file = copy((await saved()).file);
        Object.assign(file.records.programs[0], { roomId: file.records.rooms[0].ref, place: '   ' });
        expect(readFile(JSON.stringify(file)).records.programs[0].place).toBe('   ');
    });

    test('FILE-4 two absence reasons too long are counted together in one line', async () => {
        const file = copy((await saved()).file);
        file.records.center.absenceReasons = ['Sick', 'R'.repeat(81), 'S'.repeat(90)];
        const read = readFile(JSON.stringify(file));
        expect([read.records.center.absenceReasons, read.leftOut]).toEqual([['Sick'], ['2 absence reasons were longer than an absence holds (80 characters) and were left out.']]);
    });

    test('FILE-4 an absence reason longer than an absence holds is left out of the center\'s list, and the open says so; the rest stay', async () => {
        const smile = String.fromCodePoint(0x1f600);
        const file = copy((await saved()).file);
        file.records.center.absenceReasons = ['Sick', 'R'.repeat(81), smile.repeat(40), 'Family'];
        const read = readFile(JSON.stringify(file));
        expect(read.records.center.absenceReasons).toEqual(['Sick', smile.repeat(40), 'Family']);
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), read, { name: 'New Example' });
        expect(answer.report.problems).toEqual(['1 absence reason was longer than an absence holds (80 characters) and was left out.']);
        expect(door.records.centers[0].Absence_Reasons__c).toBe(['Sick', smile.repeat(40), 'Family'].join('\n'));
    });

    test('FILE-4 a damaged file is refused before the location is made: nothing is saved, and the admin is told in plain words', async () => {
        const file = copy((await saved()).file);
        file.records.teachers[0].name = 42;
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const said = [];
        // As the file panel does: the file read first, then opened only if it reads.
        try {
            await fileWork(adapterOf(door), { do: 'open', file: readFile(JSON.stringify(file)), name: 'New Example' }, { location: null, savedAt: AT.savedAt }, (w) => said.push(w), (e) => `Said: ${e.message}`);
        } catch (e) {
            said.push({ refused: e.message });
        }
        expect(said).toEqual([{ refused: DAMAGED }]);
        expect(door.records.centers ?? []).toEqual([]);
    });

    test('FILE-4 the field limits are Salesforce\'s own: each length, number size and choice list as its object holds it', () => {
        const fs = require('fs');
        const path = require('path');
        const objects = path.join(__dirname, '../../../../../salesforce/force-app/main/default/objects');
        // Every kind of record a file holds, as the reader lists them, so a new one is held to its object too.
        const KIND = { center: 'center', ...Object.fromEntries(LISTS.map(({ list, kind }) => [list, kind])) };
        const checked = [];
        for (const [list, limits] of Object.entries(FIELD_LIMITS)) {
            for (const [field, limit] of Object.entries(limits)) {
                // A message's sent time is written on its own (Sent_At__c, a date and time: no length or choice).
                if (limit.kind === 'none' || field === 'sentAt') continue;
                // The center's last ID number is the series' own field, not one of a location's (DATA-63).
                if (list === 'center' && field === 'lastIdNumber') {
                    const series = fs.readFileSync(path.join(objects, 'Kvell_Id_Series__c', 'fields', 'Last__c.field-meta.xml'), 'utf8');
                    expect([limit.digits, series.match(/<precision>(\d+)</)?.[1], series.match(/<scale>(\d+)</)?.[1]]).toEqual([15, '15', '0']);
                    checked.push('center.lastIdNumber');
                    continue;
                }
                const { apiName, fields } = toRecordFields(KIND[list], { [field]: null });
                const [name] = Object.keys(fields);
                checked.push(`${apiName}.${name}`);
                const xml = name === 'Name' ? fs.readFileSync(path.join(objects, apiName, `${apiName}.object-meta.xml`), 'utf8').match(/<nameField>[\s\S]*?<\/nameField>/)[0] : fs.readFileSync(path.join(objects, apiName, 'fields', `${name}.field-meta.xml`), 'utf8');
                const tag = (t) => xml.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1];
                const type = tag('type');
                const where = `${list}.${field} (${apiName}.${name}, ${type})`;
                if (limit.kind === 'text') expect([where, limit.max]).toEqual([where, name === 'Name' ? 80 : type === 'Phone' ? 40 : Number(tag('length'))]);
                if (limit.kind === 'email') expect([where, type, limit.max]).toEqual([where, 'Email', 80]);
                if (['texts', 'dates', 'weeks', 'weekMarks'].includes(limit.kind)) expect([where, limit.max]).toEqual([where, Number(tag('length'))]);
                if (limit.kind === 'number') expect([where, limit.digits, tag('scale')]).toEqual([where, Number(tag('precision')), '0']);
                if (limit.kind === 'choice' || limit.kind === 'choices') {
                    const values = [...xml.matchAll(/<fullName>([^<]+)<\/fullName>\s*<default>/g)].map((m) => m[1]);
                    const written = limit.of.map((v) => toRecordFields(KIND[list], { [field]: limit.kind === 'choices' ? [v] : v }).fields[name]);
                    expect([where, tag('restricted'), [...written].sort()]).toEqual([where, 'true', [...values].sort()]);
                }
            }
        }
        // Every restricted choice, text length and number size on the objects a file brings in is in the table.
        const written = new Set(checked);
        const NOT_WRITTEN = ['Kvell_Room_Age_Group__c', 'Kvell_Special_Day_Room__c', 'Kvell_Center__c.Kvell_Email__c', 'Kvell_Center__c.Words__c'];
        for (const apiName of new Set(Object.keys(KIND).map((l) => toRecordFields(KIND[l], {}).apiName))) {
            for (const file of fs.readdirSync(path.join(objects, apiName, 'fields'))) {
                const xml = fs.readFileSync(path.join(objects, apiName, 'fields', file), 'utf8');
                const name = `${apiName}.${file.replace('.field-meta.xml', '')}`;
                const limited = /<length>|<precision>|<restricted>true/.test(xml) || /<type>(Email|Phone)<\/type>/.test(xml);
                if (limited && !NOT_WRITTEN.some((n) => name.startsWith(n))) expect([name, written.has(name)]).toEqual([name, true]);
            }
        }
    });

    test('FILE-4 dates edited straight in Salesforce that can\'t be read are left out, not the file: the open says so in plain words', async () => {
        const file = copy((await saved()).file);
        file.records.specialDays[0].skippedDates = ['2026-12-18', '12/25'];
        const block = file.records.usualBlocks[0];
        Object.assign(block, { repeats: 'dates', dates: ['2026-12-08', 'next week', '2026-12-15', 'soon'] });
        const read = readFile(JSON.stringify(file));
        expect([read.records.specialDays[0].skippedDates, read.records.usualBlocks[0].dates]).toEqual([['2026-12-18'], ['2026-12-08', '2026-12-15']]);
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), read, { name: 'New Example' });
        // At the source the block never applied (DATA-46); here its good dates do, and the line says so.
        expect(answer.report.problems).toEqual(["1 skipped date couldn't be read and was left out.", "2 chosen dates of usual schedule blocks couldn't be read and were left out; the rest of those blocks' dates now apply."]);
        expect(door.records.specialDays[0].Skipped_Dates__c).toBe('2026-12-18');
    });

    test('FILE-4 a block on chosen dates none of which can be read is left out whole, named, never half saved; one unreadable date is said once', async () => {
        const file = copy((await saved()).file);
        const [one, none] = file.records.usualBlocks;
        Object.assign(one, { repeats: 'dates', dates: ['2026-12-08', '8 Dec'] });
        Object.assign(none, { repeats: 'dates', dates: ['soon', 'later'] });
        const teacher = file.records.teachers.find((t) => t.ref === none.teacherId).name;
        const room = file.records.rooms.find((r) => r.ref === none.roomId)?.name;
        const read = readFile(JSON.stringify(file));
        expect(read.records.usualBlocks.map((b) => b.ref)).not.toContain(none.ref);
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), read, { name: 'New Example' });
        expect(answer.ok).toBe(true);
        expect(answer.report.problems).toEqual([
            "1 chosen date of a usual schedule block couldn't be read and was left out; the rest of that block's dates now apply.",
            `A usual schedule block for ${teacher}${room ? ` in ${room}` : ''} was left out, as none of its chosen dates could be read.`
        ]);
        expect([door.records.usualBlocks.length, answer.report.counts.usualBlocks]).toEqual([file.counts.usualBlocks - 1, file.counts.usualBlocks - 1]);
    });

    test('FILE-4 a weekly or every-2-weeks block\'s leftover dates that can\'t be read are cleared without a word: only a block on chosen dates is said', async () => {
        const file = copy((await saved()).file);
        const [weekly, every2] = file.records.usualBlocks;
        Object.assign(weekly, { repeats: 'weekly', dates: ['12/25'] });
        Object.assign(every2, { repeats: 'every2', dates: ['soon', '2026-12-08'] });
        const read = readFile(JSON.stringify(file));
        expect(read.leftOut).toBeUndefined();
        expect(read.records.usualBlocks.slice(0, 2).map((b) => b.dates)).toEqual([[], ['2026-12-08']]);
        const answer = await openFile(adapterOf(memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } })), read, { name: 'New Example' });
        expect(answer.report.problems).toEqual([]);
    });

    test('FILE-4 a sent time as Salesforce sends one reads, its offset up to 14 hours either way', async () => {
        const file = copy((await saved()).file);
        for (const sentAt of ['2026-12-07T10:00:00.000+0000', '2026-12-07T10:00:00.000+14:00', '2026-12-07T10:00:00-1200']) {
            file.records.messages[0].sentAt = sentAt;
            expect(readFile(JSON.stringify(file)).records.messages[0].sentAt).toBe(sentAt);
        }
    });

    test('FILE-1 FILE-4 a file made by hand with the center\'s id and Kvell\'s email address opens without them', async () => {
        const file = copy((await saved()).file);
        Object.assign(file.records.center, { id: 'a0Bxx0000000001', kvellEmail: 'kvell@example.invalid' });
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        expect(door.records.centers[0].Id).not.toBe('a0Bxx0000000001');
        expect(door.records.centers[0].Kvell_Email__c).toBeUndefined();
    });

    test('a whole one reads as it was saved', async () => {
        const { file } = await saved();
        expect(readFile(JSON.stringify(file))).toEqual(file);
    });
});

describe('MSG-500 MSG-501 telling a room in a Kvell file', () => {
    test('MSG-500 MSG-501 the setting travels with the center, and a room message keeps who was covering where, in the file\'s names and back', async () => {
        const data = everything();
        data.center = { ...data.center, tellRoom: true };
        const pre = data.rooms.find((r) => r.name === 'Pre-K').id;
        data.messages = [...data.messages, {
            id: 'm2', teacherId: 't-ben', date: '2026-12-07', subject: "Who's in your room", body: 'Ana Example will be in Pre-K.', status: 'draft', channel: 'copy', kind: 'room',
            before: JSON.stringify([{ teacherId: 't-ana', name: 'Ana Example', roomId: pre, start: '09:00', end: '10:00' }])
        }];
        const { file } = await saved(data);
        expect(file.records.center.tellRoom).toBe(true);
        const note = file.records.messages.find((m) => m.kind === 'room');
        const [kept] = JSON.parse(note.before);
        expect([kept.teacherId, kept.roomId]).toEqual([file.records.teachers.find((t) => t.name === 'Ana Example').ref, file.records.rooms.find((r) => r.name === 'Pre-K').ref]);
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        expect(door.records.centers[0].Tell_Room__c).toBe(true);
        const opened = door.records.messages.find((m) => m.Kind__c === 'Room');
        const [back] = JSON.parse(opened.Before__c);
        expect([back.teacherId, back.roomId]).toEqual([door.records.teachers.find((t) => t.Name === 'Ana Example').Id, door.records.rooms.find((r) => r.Name === 'Pre-K').Id]);
    });
});

describe('SETUP-500 hours for payroll in a Kvell file', () => {
    test('SETUP-500 the center\'s settings for hours for payroll travel with it, and open as they were', async () => {
        const data = everything();
        data.center = { ...data.center, payrollHours: true, payPeriod: 'twoWeeks', payPeriodFrom: '2026-11-30', breaksInTotals: true };
        const { file } = await saved(data);
        expect(file.records.center).toMatchObject({ payrollHours: true, payPeriod: 'twoWeeks', payPeriodFrom: '2026-11-30', breaksInTotals: true });
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        expect(door.records.centers[0]).toMatchObject({ Hours_For_Payroll__c: true, Pay_Period__c: 'Every two weeks', Pay_Period_From__c: '2026-11-30', Breaks_In_Totals__c: true });
    });
});

describe('FILE-21 DATA-63 D235 D280 the ID numbers in a Kvell file', () => {
    /** A center whose first teacher holds a typed number and whose last number made is 12. */
    function numbered() {
        const data = everything();
        data.teachers = data.teachers.map((t, i) => (i === 0 ? { ...t, employeeNumber: 'P-7' } : i === 1 ? { ...t, employeeNumber: '12' } : t));
        data.center = { ...data.center, lastIdNumber: 12 };
        return data;
    }

    test('FILE-21 every teacher\'s ID number and the center\'s last go in the file and open as they were', async () => {
        const { file } = await saved(numbered());
        expect(file.records.center.lastIdNumber).toBeGreaterThanOrEqual(12); // the keeper numbered the rest after it
        expect(file.records.teachers.slice(0, 2).map((t) => t.employeeNumber)).toEqual(['P-7', '12']);
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        expect(door.state().idLast).toBeGreaterThanOrEqual(12); // kept with the center's data, never on the location
        expect(door.records.centers[0]).not.toHaveProperty('Last_Id_Number__c');
        expect(door.records.teachers.slice(0, 2).map((t) => t.Employee_Number__c)).toEqual(['P-7', '12']);
    });

    test('FILE-21 a file saved before ID numbers opens, its teachers numbered by the keeper and not reported as different', async () => {
        const { file } = await saved(numbered());
        delete file.records.center.lastIdNumber;
        for (const t of file.records.teachers) delete t.employeeNumber;
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        const numbers = door.records.teachers.map((t) => t.Employee_Number__c);
        expect(numbers.every((n) => /^\d+$/.test(n))).toBe(true);
        expect(new Set(numbers).size).toBe(numbers.length);
    });

    test('FILE-21 DATA-65 a teacher whose number another teacher here holds is given a new one, and the open says so by name', async () => {
        const { file } = await saved(numbered());
        const door = doorOf(numbered());
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'Moved Example', from: door.records.centers[0].Id });
        const first = file.records.teachers[0];
        const now = door.records.teachers.find((t) => t.Center__c !== door.records.centers[0].Id && t.Name === first.name);
        expect(now.Employee_Number__c).not.toBe('P-7');
        expect(answer.report.problems).toContain(`${first.name}'s ID number P-7 is already held here, so ${first.name} has ID number ${now.Employee_Number__c}.`);
    });
});

describe('FILE-22 DATA-67 an erased person in a Kvell file', () => {
    /** A center with two inactive teachers, each erased, and one still here. */
    async function withErased() {
        const data = everything();
        data.teachers.push(
            { id: 't-x', name: 'Xia Fernwood', role: 'assistant', active: false, email: 'xia.fernwood@example.invalid', mobile: '555-0191', employeeNumber: '7001' },
            { id: 't-y', name: 'Yan Larkspur', role: 'assistant', active: false, email: 'yan.larkspur@example.invalid', mobile: '555-0192', employeeNumber: '7002' }
        );
        const door = doorOf(data);
        const location = door.records.centers[0].Id;
        for (const name of ['Xia Fernwood', 'Yan Larkspur']) {
            const t = door.records.teachers.find((x) => x.Name === name);
            const answer = door.apply({ erase: t.Id, name, location, seen: door.now() });
            expect(answer.ok).toBe(true);
        }
        return { door, location, file: await saveFile(adapterOf(door), location, AT) };
    }

    test('FILE-22 an erased person goes in the file as "Former teacher", marked erased, with nothing else of them; two stay two', async () => {
        const { file } = await withErased();
        const former = file.records.teachers.filter((t) => t.erased);
        expect(former.map((t) => t.name)).toEqual(['Former teacher', 'Former teacher']);
        expect(former.map((t) => t.ref).length).toBe(2);
        expect(new Set(former.map((t) => t.ref)).size).toBe(2);
        const text = JSON.stringify(file).toLowerCase();
        for (const s of ['xia', 'fernwood', 'yan', 'larkspur', '555-0191', '555-0192', '7001', '7002']) expect(text).not.toContain(s);
        expect(file.records.teachers.filter((t) => !t.erased).every((t) => t.erased === false)).toBe(true);
    });

    test('FILE-22 DATA-67 a file holding erased people opens for any admin, who need not be an overseer: they come in erased, with no number', async () => {
        const { file } = await withErased();
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' }, overseers: [] });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        const gone = door.records.teachers.filter((t) => t.Erased__c);
        expect(gone.map((t) => t.Name)).toEqual(['Former teacher', 'Former teacher']);
        expect(gone.every((t) => !t.Employee_Number__c && t.Active__c === false && !t.Email__c && !t.Mobile__c)).toBe(true);
        expect(door.records.teachers.filter((t) => !t.Erased__c).every((t) => t.Erased__c === undefined || t.Erased__c === false)).toBe(true);
        expect(door.records.teachers.filter((t) => !t.Erased__c).every((t) => t.Employee_Number__c)).toBe(true);
    });

    test('FILE-22 a file saved before an erasure holds the person as they were, and opening it brings them back', async () => {
        const data = everything();
        data.teachers.push({ id: 't-x', name: 'Xia Fernwood', role: 'assistant', active: false, email: 'xia.fernwood@example.invalid', employeeNumber: '7001' });
        const { door, location, file: older } = await saved(data);
        const t = door.records.teachers.find((x) => x.Name === 'Xia Fernwood');
        expect(door.apply({ erase: t.Id, name: 'Xia Fernwood', location, seen: door.now() }).ok).toBe(true);
        const other = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        await openFile(adapterOf(other), readFile(JSON.stringify(older)), { name: 'Back Example' });
        const back = other.records.teachers.find((x) => x.Name === 'Xia Fernwood');
        expect(back.Email__c).toBe('xia.fernwood@example.invalid');
        expect(back.Erased__c).toBeFalsy();
    });
});

describe('opening a Kvell file', () => {
    test('FILE-5 FILE-6 a file opens in an empty Kvell with everything it holds, and the check says so', async () => {
        const { file } = await saved();
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const seen = [];
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' }, (done, total) => seen.push([done, total]));
        expect(answer).toMatchObject({ ok: true, report: { counts: file.counts } });
        clean(answer.report);
        expect(seen[0][0]).toBe(0);
        expect(seen.at(-1)[0]).toBe(seen.at(-1)[1]);
        expect(door.records.centers).toEqual([expect.objectContaining({ Name: 'New Example' })]);
        // FILE-7: what this copy's own is isn't taken over, and a sent message stays sent, when it was.
        expect(door.records.centers[0].Kvell_Email__c).toBeUndefined();
        expect(door.records.centers[0].Setup_Done__c).toBe('center;rooms');
        expect(door.records.messages[0]).toMatchObject({ Status__c: 'Sent', Sent_At__c: '2026-12-07T10:00:00.000Z' });
        expect(JSON.parse(door.records.messages[0].Before__c).map((s) => s.roomId ?? s.roomIds[0])).toEqual([door.records.rooms.find((r) => r.Name === 'Pre-K').Id, door.records.programs.find((p) => p.Name === 'Saturday Family Gym').Id]);
        // A file saved from the new one holds the same.
        door.wait(5000);
        const back = await saveFile(adapterOf(door), answer.location, AT);
        expect(back.counts).toEqual(file.counts);
    });

    // D255: the preview places its centers from the day it shows, so a Kvell file made there (Setup's History, Back up or move) holds those days.
    test.each(['demo', 'cycle'])('DATA-60 FILE-6 the %s example center placed from another day (a Thursday) goes into a file and arrives whole', async (key) => {
        const { file } = await saved(exampleCenter(key, '2027-01-14'));
        const answer = await openFile(adapterOf(memoryDoor({}, { me: 'u1' })), file, { name: 'Moved Example' });
        clean(answer.report);
        expect(answer.report.counts).toEqual(file.counts);
    });

    test.each(['demo', 'split', 'large'])('FILE-6 the %s example center arrives whole', async (key) => {
        const { file } = await saved(exampleCenter(key));
        const answer = await openFile(adapterOf(memoryDoor({}, { me: 'u1' })), file, { name: 'Moved Example' });
        clean(answer.report);
        expect(answer.report.counts).toEqual(file.counts);
    });

    test('FILE-5 it opens beside a location already there, which stays exactly as it was', async () => {
        const { door, location, file } = await saved();
        const mine = () => copy(door.load(null, null, location).records);
        const before = mine();
        const answer = await openFile(adapterOf(door), file, { name: 'Second Example', from: location });
        clean(answer.report);
        const after = mine();
        for (const list of Object.keys(before)) expect([list, after[list].map((r) => ({ ...r, Center__c: undefined, OwnerId: undefined, Only_People_Chosen__c: undefined }))]).toEqual([list, before[list].map((r) => ({ ...r, Center__c: undefined, OwnerId: undefined, Only_People_Chosen__c: undefined }))]);
        expect(answer.location).not.toBe(location);
        // ACCESS-44: kept to the one who opened it.
        expect(door.records.centers.find((c) => c.Id === answer.location).Only_People_Chosen__c).toBe(true);
    });

    test('FILE-5 no save brings in more than 200 records, and the history never says what is in one', async () => {
        const { file } = await saved(exampleCenter('large'));
        const door = memoryDoor({}, { me: 'u1' });
        const adapter = adapterOf(door);
        const sizes = [];
        await openFile({ ...adapter, apply: async (c) => {
            sizes.push(c.steps[0].records?.length ?? 1);
            return adapter.apply(c);
        } }, file, { name: 'Moved Example' });
        expect(Math.max(...sizes)).toBe(200);
        const entries = door.history.flatMap((e) => e.records).filter((r) => r.from);
        expect(entries.every((r) => r.before === null && r.after === null)).toBe(true);
    });

    test('FILE-5 HIST-8 a file goes only into the location it made, untouched since, and opening can\'t be undone', async () => {
        const { door, location, file } = await saved();
        const fill = (at, group) => door.apply({ label: 'x', area: 'Setup', action: 'Added', group, seen: door.now(), location: at, steps: [{ op: 'fill', o: 'Kvell_Teacher__c', records: [{ ref: 'x', name: 'X', fields: { Name: 'X' } }] }] });
        const refusal = { ok: false, kind: 'refused', message: "This location has been changed since, so the file can't be added to it. Nothing was saved." };
        expect(fill(location, `file:${ID}`)).toEqual(refusal);
        const { location: made } = await openFile(adapterOf(door), file, { name: 'Second Example', from: location });
        expect(fill(made, 'another')).toEqual(refusal);
        expect(door.apply({ undo: door.history.at(-1).id, location: made })).toMatchObject({ ok: false, message: "Opening a Kvell file can't be undone." });
        expect(fill(made, `file:${ID}`)).toMatchObject({ ok: true });
        door.apply({ label: 'x', area: 'Rooms', action: 'Added', seen: door.now(), location: made, steps: [{ op: 'create', o: 'Kvell_Room__c', fields: { Name: 'Theirs', Child_Count__c: 4 } }] });
        expect(fill(made, `file:${ID}`)).toEqual(refusal);
    });

    test('FILE-8 stopped part way, opening it again goes on from there and nothing comes in twice', async () => {
        const { file } = await saved();
        const door = memoryDoor({}, { me: 'u1' });
        const adapter = adapterOf(door);
        let calls = 0;
        // The third save goes through but its answer is lost; the fourth is never sent.
        const flaky = { ...adapter, apply: async (c) => {
            const answer = await adapter.apply(c);
            if (++calls === 3) throw new Error('network');
            return answer;
        } };
        await expect(openFile(flaky, file, { name: 'Moved Example' })).rejects.toThrow('network');
        const answer = await openFile(adapter, file, { name: 'Moved Example' });
        clean(answer.report);
        expect([door.records.centers.length, door.records.rooms.length, door.records.teachers.length]).toEqual([1, file.counts.rooms, file.counts.teachers]);
    });

    test('FILE-7 requests not read yet are counted: the day each arrived is now the day it was opened', async () => {
        const data = everything();
        data.requests.push({ id: 'rq3', teacherId: null, source: 'email', reason: 'Sick', status: 'new', text: 'Out tomorrow', added: '2026-12-03T10:00:00.000Z' });
        const { file } = await saved(data);
        const { report } = await openFile(adapterOf(memoryDoor({}, { me: 'u1' })), file, { name: 'Moved Example' });
        clean(report);
        expect(report.unread).toBe(1);
        expect(file.records.requests.find((r) => r.status === 'new').added).toBe('2026-12-03T10:00:00.000Z');
    });

    test('FILE-5 a name another location has is refused, unless it is the one being gone on with', async () => {
        const { door, location, file } = await saved();
        const asked = { name: 'example center', from: location, others: ['Example Center'] };
        expect(await openFile(adapterOf(door), file, asked)).toEqual({ ok: false, message: 'There is already a location called example center.', location: null });
        const first = await openFile(adapterOf(door), file, { ...asked, name: 'Moved Example' });
        // FILE-8: the same file again, whatever is typed now, is the one it made, under its name.
        const again = await openFile(adapterOf(door), file, { ...asked, name: 'Moved Example 2', others: ['Example Center', 'Moved Example'] });
        expect(again).toEqual(first);
        expect(door.records.centers).toHaveLength(2);
    });

    test('FILE-7 a message whose day can\'t be read begins from none, and is no bar to the rest', async () => {
        const data = everything();
        data.messages[0].before = 'nonsense';
        const { file } = await saved(data);
        const { report } = await openFile(adapterOf(memoryDoor({}, { me: 'u1' })), file, { name: 'Moved Example' });
        clean(report);
    });

    test('FILE-10 one opened from a file is removed with all of it and nothing else, until something is changed there', async () => {
        const { door, location, file } = await saved();
        const before = Object.fromEntries(Object.entries(door.records).map(([list, r]) => [list, r.length]));
        const open = async (name, id) => (await openFile(adapterOf(door), { ...file, id }, { name, from: location })).location;
        const remove = (id, o = {}) => door.apply({ label: 'x', area: 'Setup', action: 'Removed', seen: door.now(), location: id, steps: [{ op: 'removeLocation', o: 'Kvell_Center__c', id, name: 'It' }], ...o });
        const offered = (id) => door.load(null, null, id).locations.filter((l) => l.removable).map((l) => l.id);
        const copy1 = await open('Copy One', 'b'.repeat(32));
        door.wait(5000);
        expect([offered(location), offered(copy1)]).toEqual([[], [copy1]]);
        expect(remove(location)).toMatchObject({ ok: false });
        expect(remove(copy1)).toMatchObject({ ok: true, more: false });
        expect(Object.fromEntries(Object.entries(door.records).map(([list, r]) => [list, r.length]))).toEqual(before);
        const copy2 = await open('Copy Two', 'c'.repeat(32));
        door.apply({ label: 'x', area: 'Teachers', action: 'Added', seen: door.now(), location: copy2, steps: [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Theirs', Role__c: 'Lead' } }] });
        door.wait(5000);
        expect([offered(copy2), remove(copy2)]).toEqual([[], expect.objectContaining({ ok: false })]);
        const copy3 = await open('Copy Three', 'd'.repeat(32));
        door.wait(5000);
        door.records.requests.push({ Id: 'came', Center__c: copy3, Status__c: 'New', CreatedDate: door.now() });
        expect(remove(copy3)).toMatchObject({ ok: false });
        // Nothing else passes for the file's own change.
        const copy4 = await open('Copy Four', 'e'.repeat(32));
        expect(door.apply({ label: 'x', area: 'Teachers', action: 'Added', group: `file:${'e'.repeat(32)}`, seen: door.now(), location: copy4, steps: [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Theirs', Role__c: 'Lead' } }] }))
            .toMatchObject({ ok: false });
    });

    test('FILE-6 what is missing, different or extra is said by name, never with a private detail', async () => {
        const { file } = await saved();
        const door = memoryDoor({}, { me: 'u1' });
        const adapter = adapterOf(door);
        const tampered = { ...adapter, part: async (l, list, after) => {
            const got = await adapter.part(l, list, after);
            if (list === 'teachers') got.records.splice(0, 1);
            if (list === 'absences') got.records[0].Reason__c = 'Changed';
            if (list === 'rooms') got.records.push({ Id: 'extra', Name: 'Extra' });
            if (list === 'centers') Object.assign(got.records[0], { Time_Zone__c: 'America/Chicago', Words__c: '{}' });
            return got;
        } };
        const { report } = await openFile(tampered, file, { name: 'Moved Example' });
        expect(report.problems).toEqual([
            "The center's details aren't the same.",
            "The center's words aren't the same.",
            '1 more record is there than in the file (rooms).',
            `${file.records.teachers[0].name} didn't arrive.`,
            "An absence for Ben Sample on Dec 8, 2026 arrived, but isn't the same."
        ]);
    });

    test('FILE-4 requests that change each other round and round are refused before anything is saved', async () => {
        const file = copy((await saved()).file);
        Object.assign(file.records.requests[0], { replacesId: file.records.requests[1].ref });
        Object.assign(file.records.requests[1], { replacesId: file.records.requests[0].ref });
        expect(() => readFile(JSON.stringify(file))).toThrow('damaged');
    });
});

describe('FILE-9 what a screen is told', () => {
    const told = async (adapter, asked, at) => {
        const said = [];
        await fileWork(adapter, asked, at, (w) => said.push(w), (e) => `Said: ${e.message}`);
        return said;
    };

    test('saving and opening say how far they are, then how it went', async () => {
        const { door, location, file } = await saved();
        const saving = await told(adapterOf(door), { do: 'save', id: ID }, { location, words: {}, savedAt: AT.savedAt });
        expect([saving[0], saving.at(-1)]).toEqual([{ doing: 'save', done: 0, total: 0 }, { did: 'save', file }]);
        const opening = await told(adapterOf(door), { do: 'open', file, name: 'Second Example' }, { location, words: {} });
        expect(opening.at(-1)).toMatchObject({ did: 'open', location: expect.any(String) });
        expect(opening.at(-1).report.problems.filter((p) => !/ is already held here, so /.test(p))).toEqual([]);
    });

    test('a refusal and a failure are each said in words', async () => {
        const { door, location, file } = await saved();
        const adapter = adapterOf(door);
        const refused = { ...adapter, apply: async () => ({ ok: false, kind: 'refused', message: 'No.' }) };
        expect((await told(refused, { do: 'open', file, name: 'x' }, { location, words: {} })).at(-1)).toEqual({ did: 'open', error: 'No.' });
        let n = 0;
        const later = { ...adapter, apply: async (c) => (++n > 1 ? { ok: false, message: 'Not that.' } : adapter.apply(c)) };
        expect((await told(later, { do: 'open', file, name: 'x' }, { location, words: {} })).at(-1)).toEqual({ did: 'open', error: 'Not that.' });
        const down = { ...adapter, part: async () => { throw new Error('offline'); } };
        expect((await told(down, { do: 'save', id: ID }, { location })).at(-1)).toEqual({ did: 'save', error: 'Said: offline' });
        const changing = { ...adapter, look: async () => ({ now: door.now(), entries: [{}] }) };
        expect((await told(changing, { do: 'save', id: ID }, { location })).at(-1).error).toMatch(/Something changed/);
    });
});

describe('SETUP-150 SETUP-155 the school calendar\'s marks in a Kvell file', () => {
    test('SETUP-150 SETUP-155 a day\'s mark from the school\'s calendar goes in the file and comes back when it is opened; a day added by hand has none', async () => {
        const MARK = '1 e1 d1 uid:a@school.example';
        const data = everything();
        data.center.specialDays = [...data.center.specialDays, { id: 'sd2', date: '2026-12-21', label: 'Winter break', closed: true, skippedDates: [], roomIds: [], fromCalendar: MARK }];
        data.calendarEvents = [{ id: 'ce1', name: 'Winter break', key: 'uid:a@school.example', first: '2026-12-21', last: '2026-12-21', eventPrint: 'e1', datesPrint: 'd9' }]; // SETUP-155
        const { door, location, file } = await saved(data);
        expect(file.records.specialDays.map((d) => [d.label, d.fromCalendar ?? null]).sort()).toEqual([['Closed', null], ['Winter break', MARK]]);
        const { location: other } = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'Second Example', from: location });
        const opened = door.records.specialDays.filter((d) => d.Center__c === other);
        expect(opened.map((d) => [d.Name, d.From_Calendar__c ?? null]).sort()).toEqual([['Closed', null], ['Winter break', MARK]]);
        expect(file.records.calendarEvents.map((a) => [a.key, a.first, a.datesPrint])).toEqual([['uid:a@school.example', '2026-12-21', 'd9']]);
        const events = door.records.calendarEvents.filter((a) => a.Center__c === other);
        expect(events.map((a) => [a.Name, a.Event_Key__c, a.First_Day__c, a.Last_Day__c, a.Event_Print__c, a.Dates_Print__c])).toEqual([['Winter break', 'uid:a@school.example', '2026-12-21', '2026-12-21', 'e1', 'd9']]);
    });

    test('FILE-4 SETUP-155 a file saved before Kvell kept the calendar\'s events opens, with none; one that says it has some and doesn\'t is still damaged', async () => {
        const { door, location, file } = await saved(everything());
        const older = copy(file);
        delete older.records.calendarEvents;
        delete older.counts.calendarEvents;
        const read = readFile(JSON.stringify(older));
        expect(read.records.calendarEvents).toEqual([]);
        const { location: other } = await openFile(adapterOf(door), read, { name: 'Older Example', from: location });
        expect(door.records.specialDays.filter((d) => d.Center__c === other).length).toBe(file.records.specialDays.length);
        expect(door.records.calendarEvents.filter((a) => a.Center__c === other)).toEqual([]);
        const cut = copy(file);
        cut.counts.calendarEvents = 1;
        delete cut.records.calendarEvents;
        expect(() => readFile(JSON.stringify(cut))).toThrow('damaged');
    });
});

describe('FILE-12 R43 a Kvell file carries the days changed for one day only', () => {
    test('FILE-12 DATA-48 a day change goes in the file naming its teacher in the file, and comes back so', async () => {
        const data = everything();
        data.dayChanges = [{ id: 'dc1', teacherId: 't-ana', date: '2026-12-07', kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: null, end: null }];
        const { file } = await saved(data);
        expect(file.counts.dayChanges).toBe(1);
        const inFile = file.records.dayChanges[0];
        expect(inFile).toMatchObject({ date: '2026-12-07', kind: 'break', usualStart: '12:30', usualEnd: '13:00' });
        expect(inFile.teacherId).toMatch(/^teachers-\d+$/);
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        const [made] = door.records.dayChanges;
        expect(made).toMatchObject({ Date__c: '2026-12-07', Kind__c: 'Break' });
        expect(door.records.teachers.find((t) => t.Id === made.Teacher__c).Name).toBe(data.teachers.find((t) => t.id === 't-ana').name);
        // A kind the file may not hold is refused with the file.
        const bad = copy(file);
        bad.records.dayChanges[0].kind = 'nap';
        expect(() => readFile(JSON.stringify(bad))).toThrow();
    });
});

describe('FILE-17 R47 a Kvell file carries the teacher form\'s rules', () => {
    test('FILE-17 DATA-53 notice, the form\'s words, the room note and a no-new-time-off day go in the file and come back; notice the file may not hold is refused', async () => {
        const data = everything();
        data.center = { ...data.center, noticeHours: 30, formWords: 'Please call Robin.', noteRoomOut: true, specialDays: [{ id: 'n1', date: '2026-12-10', label: 'Inspection', closed: false, noNewTimeOff: true, roomIds: [] }] };
        const { file } = await saved(data);
        expect(file.records.center).toMatchObject({ noticeHours: 30, formWords: 'Please call Robin.', noteRoomOut: true });
        expect(file.records.specialDays.find((d) => d.label === 'Inspection')).toMatchObject({ noNewTimeOff: true });
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        expect(door.records.centers[0]).toMatchObject({ Notice_Needed__c: 30, Form_Words__c: 'Please call Robin.', Note_Room_Out__c: true });
        expect(door.records.specialDays.find((d) => d.Name === 'Inspection')).toMatchObject({ No_New_Time_Off__c: true });
        const bad = copy(file);
        bad.records.center.noticeHours = 10000;
        expect(() => readFile(JSON.stringify(bad))).toThrow();
    });
});

describe('FILE-16 R45 a Kvell file carries a meeting\'s weeks', () => {
    test('FILE-16 DATA-52 a weekly meeting\'s weeks go in the file and come back; a week the file may not hold is refused', async () => {
        const data = everything();
        data.meetings = [{ id: 'mt1', teacherId: 't-ana', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, dates: [], weeks: [1, 3], start: '13:00', end: '14:00' }];
        const { file } = await saved(data);
        expect(file.records.meetings[0].weeks).toEqual([1, 3]);
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        expect(door.records.meetings[0].Weeks__c).toBe('1,3');
        const bad = copy(file);
        bad.records.meetings[0].weeks = [9];
        expect(() => readFile(JSON.stringify(bad))).toThrow();
    });
});

describe('FILE-15 R46 a Kvell file carries hours switched for one day', () => {
    test('FILE-15 DATA-51 the Hours kind and the switch key go in the file and come back', async () => {
        const data = everything();
        data.dayChanges = [{ id: 'h1', teacherId: 't-ana', date: '2026-12-07', kind: 'hours', switchKey: 's1', usualStart: '07:00', usualEnd: '15:00', start: '10:00', end: '18:00' }];
        const { file } = await saved(data);
        expect(file.records.dayChanges[0]).toMatchObject({ kind: 'hours', switchKey: 's1', start: '10:00', end: '18:00' });
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        expect(door.records.dayChanges[0]).toMatchObject({ Kind__c: 'Hours', Switch_Key__c: 's1' });
        // A key longer than Salesforce holds is refused with the file.
        const bad = copy(file);
        bad.records.dayChanges[0].switchKey = 'k'.repeat(41);
        expect(() => readFile(JSON.stringify(bad))).toThrow();
    });
});

describe('FILE-13 R44 a Kvell file carries the meetings', () => {
    test('FILE-13 DATA-49 a meeting goes in the file naming its person in the file, its key kept, and comes back so', async () => {
        const data = everything();
        data.meetings = [{ id: 'mt1', teacherId: 't-ana', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, dates: [], start: '13:00', end: '14:00' }];
        const { file } = await saved(data);
        expect(file.counts.meetings).toBe(1);
        const inFile = file.records.meetings[0];
        expect(inFile).toMatchObject({ name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, start: '13:00', end: '14:00' });
        expect(inFile.teacherId).toMatch(/^teachers-\d+$/);
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        const [made] = door.records.meetings;
        expect(made).toMatchObject({ Label__c: 'Staff meeting', Meeting_Key__c: 'k1', Repeats__c: 'Every Week', Weekday__c: 'Monday' });
        expect(door.records.teachers.find((t) => t.Id === made.Teacher__c).Name).toBe(data.teachers.find((t) => t.id === 't-ana').name);
        // A repeat the file may not hold is refused with the file; an older file without meetings opens with none.
        const bad = copy(file);
        bad.records.meetings[0].repeats = 'every2';
        expect(() => readFile(JSON.stringify(bad))).toThrow();
        const older = copy(file);
        delete older.records.meetings;
        delete older.counts.meetings;
        expect(readFile(JSON.stringify(older)).records.meetings ?? []).toEqual([]);
    });
});

describe('FILE-11 R38 a Kvell file and D163', () => {
    test('FILE-11 DATA-46 an older file\'s block every 2 weeks, with the first date it kept, opens as it was, its first date left out; the check finds nothing missing', async () => {
        const { door, location, file } = await saved(everything());
        const older = copy(file);
        Object.assign(older.records.usualBlocks[0], { repeats: 'every2', firstDate: '2026-12-07' });
        const read = readFile(JSON.stringify(older));
        expect(read.records.usualBlocks[0].firstDate).toBeUndefined();
        const answer = await openFile(adapterOf(door), read, { name: 'Older Example', from: location });
        clean(answer.report);
        const block = door.records.usualBlocks.filter((b) => b.Center__c === answer.location || door.records.teachers.find((t) => t.Id === b.Teacher__c)?.Center__c === answer.location);
        expect(block.map((b) => b.Repeats__c)).toContain('Every 2 Weeks');
        expect(block.every((b) => !('First_Date__c' in b))).toBe(true);
    });

    test('R38 a stand-in\'s covers go in the file naming whose place they take, and come back so', async () => {
        const data = everything();
        data.covers.push({ id: 'cv-in', teacherId: 't-ben', roomId: data.rooms[0].id, date: '2026-12-07', start: '09:00', end: '10:00', standsInFor: 't-ana' });
        const { file } = await saved(data);
        const inFile = file.records.covers.find((c) => c.standsInFor);
        expect(inFile.standsInFor).toMatch(/^teachers-\d+$/);
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        const cover = door.records.covers.find((c) => c.Stands_In_For__c);
        expect(door.records.teachers.find((t) => t.Id === cover.Stands_In_For__c).Name).toBe(data.teachers.find((t) => t.id === 't-ana').name);
        expect(door.records.teachers.find((t) => t.Id === cover.Teacher__c).Name).toBe(data.teachers.find((t) => t.id === 't-ben').name);
    });
});

describe('FILE-14 R45 a Kvell file carries the center\'s cycle and each block\'s weeks', () => {
    test('FILE-14 DATA-50 the cycle, the weeks numbered and a block\'s weeks go in the file and come back so; others are refused, an older file opens with every week', async () => {
        const data = everything();
        data.center = { ...data.center, cycleWeeks: 2, weekMarks: [{ date: '2026-12-07', week: 1 }] };
        data.usualBlocks = data.usualBlocks.map((b, i) => (i === 0 ? { ...b, weeks: [2] } : b));
        const { file } = await saved(data);
        expect(file.records.center).toMatchObject({ cycleWeeks: 2, weekMarks: [{ date: '2026-12-07', week: 1 }] });
        expect(file.records.usualBlocks[0].weeks).toEqual([2]);
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        expect(door.records.centers[0]).toMatchObject({ Cycle_Weeks__c: 2, Week_Marks__c: '2026-12-07:1' });
        expect(door.records.usualBlocks.map((b) => b.Weeks__c).filter(Boolean)).toEqual(['2']);
        for (const spoil of [
            (f) => (f.records.center.cycleWeeks = 12),
            (f) => (f.records.center.weekMarks = [{ date: '2026-02-30', week: 1 }]),
            (f) => (f.records.center.weekMarks = [{ date: '2026-12-07', week: 9 }]),
            (f) => (f.records.usualBlocks[0].weeks = [0]),
            (f) => (f.records.usualBlocks[0].weeks = 'every')
        ]) {
            const bad = copy(file);
            spoil(bad);
            expect(() => readFile(JSON.stringify(bad))).toThrow();
        }
        const older = copy(file);
        delete older.records.center.cycleWeeks;
        delete older.records.center.weekMarks;
        delete older.records.usualBlocks[0].weeks;
        expect(() => readFile(JSON.stringify(older))).not.toThrow();
    });
});

describe('FILE-18 D199 a Kvell file carries telling the teacher and the decisions', () => {
    test('FILE-18 FILE-19 FILE-20 DATA-54 DATA-55 DATA-56 the center\'s contact and setting, a request not approved, a time-off message and its wording go in the file and come back', async () => {
        const data = everything();
        data.center = { ...data.center, centerContact: 'Robin', tellTeacher: true, teachersEmail: true, formOff: true };
        data.requests = [...(data.requests ?? []), { id: 'q9', teacherId: data.teachers[0].id, source: 'teacherEmail', status: 'notApproved', text: 'Away', startDate: '2026-12-09', endDate: null }];
        data.messageTemplates = [...(data.messageTemplates ?? []), { id: 'mt9', kind: 'approved', name: 'Time off approved', subject: 'Yes', body: 'Approved: {Dates}.' }];
        const { file } = await saved(data);
        expect(file.records.center).toMatchObject({ centerContact: 'Robin', tellTeacher: true });
        expect(file.records.requests.find((r) => r.text === 'Away')).toMatchObject({ status: 'notApproved' });
        const door = memoryDoor({}, { me: 'u2', users: { u2: 'Jordan' } });
        const answer = await openFile(adapterOf(door), readFile(JSON.stringify(file)), { name: 'New Example' });
        clean(answer.report);
        expect(door.records.centers[0]).toMatchObject({ Center_Contact__c: 'Robin', Tell_Teacher__c: true, Teachers_Email__c: true, Form_Off__c: true });
        expect(door.records.requests.find((r) => r.Text__c === 'Away')).toMatchObject({ Status__c: 'Not approved', Source__c: 'Teacher email' });
        expect(door.records.messageTemplates.find((t) => t.Kind__c === 'Approved')).toBeTruthy();
    });
});
