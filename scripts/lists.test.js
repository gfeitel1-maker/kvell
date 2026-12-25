/**
 * The kinds of record Kvell keeps, and the areas of its history, are written out by hand in several
 * places: in Apex for Salesforce, in JavaScript for the screens, the Kvell file and the door that
 * Windows and Cloudflare use. Adding a kind or an area means changing every one of them; this test
 * fails while a copy meant to hold every one misses one, or any copy pairs them differently, and
 * names it. Copies that hold only some by design (the change words' HELD, the preview's and the
 * demo's tables) are checked to agree, not to be complete; each says why where it is checked.
 *
 * The record kinds' truth is Salesforce's objects (salesforce/force-app/main/default/objects/) and
 * the in-memory door's table of them (core/door/memoryDoor.js, LISTS: object to list). The history
 * areas' truth is Kvell_Change__c.Area__c's values. Each copy is read from its file's text, so a copy
 * renamed or moved fails here too, rather than dropping out of the check.
 */
const fs = require('fs');
const path = require('path');
const { readSource } = require('./lib/sourceFiles');

const root = path.join(__dirname, '..');
const read = (file) => readSource(path.join(root, file));
const apex = (name) => read(`salesforce/force-app/main/default/classes/${name}.cls`);
const sorted = (list) => [...new Set(list)].sort();

/** The text `pattern` captures in `file`'s source: the body of one list. Fails when it isn't there. */
function body(source, pattern, file) {
    const m = pattern.exec(source);
    if (!m) throw new Error(`${file}: the list ${pattern} is gone; update this test to its new place`);
    return m[1];
}
const quoted = (text) => [...text.matchAll(/'(\w+)'/g)].map((m) => m[1]);
/** `{ a: 'b', … }` or `{ 'a' => 'b', … }` as [a, b] pairs. */
const pairs = (text) => [...text.matchAll(/'?(\w+)'?(?::| =>) '([\w.]+)'/g)].map((m) => [m[1], m[2]]);

// The truth.
const DOOR_ONLY = ['Kvell_Change__c', 'Kvell_Support_Log__c']; // written by the door itself, never as a step (ACCESS-20, ACCESS-21)
// The Kvell Form Link setting (FORM-25) holds the form's keys, not records: no door writes it.
// The ID series (DATA-63, D235) is the one record of the center's last ID number, kept by the door apart from any location: no step writes it either.
// Who may do what in a center moved over is KvellAccessStore's alone (docs/engineering/access-salesforce.md), and its move KvellMove's: never a kind of record a step, a load or a file holds.
const SETTINGS = ['Kvell_Form_Link__c', 'Kvell_Id_Series__c', 'Kvell_Access__c', 'Kvell_Access_Entry__c', 'Kvell_Move__c', 'Kvell_Person_Job__c'];
const objects = fs.readdirSync(path.join(root, 'salesforce/force-app/main/default/objects')).filter((o) => o.startsWith('Kvell_') && !SETTINGS.includes(o));
const writable = sorted(objects.filter((o) => !DOOR_ONLY.includes(o)));
const memoryDoor = read('core/door/memoryDoor.js');
const listOf = Object.fromEntries(pairs(body(memoryDoor, /const LISTS\s*= \{([\s\S]+?)\};/, 'memoryDoor.js')));

// Daily counts (once R6's) are still a kind the door keeps, but nothing reads or writes them since
// ratio is judged by each room's set child count (R26, D92): no loader, no file, no screen names them.
const RETIRED = { object: 'Kvell_Daily_Count__c', list: 'dailyCounts', kind: 'dailyCount' };
// The center is the file's `center`, and the two links are fields of what they link (a room's
// ageGroupIds, a special day's roomIds), not lists of their own in a Kvell file.
const NOT_FILE_LISTS = ['centers', 'roomAgeGroups', 'specialDayRooms'];

describe('the kinds of record', () => {
    test('there are kinds to check, and the door in memory names each object once', () => {
        expect(writable.length).toBeGreaterThan(15);
        expect(Object.keys(listOf).length).toBe(new Set(Object.values(listOf)).size);
    });

    test('every list of the kinds a change may write is the same: Salesforce\'s objects, both doors, and where each belongs', () => {
        expect(sorted(Object.keys(listOf))).toEqual(writable);
        expect(sorted(quoted(body(apex('KvellDoor'), /OBJECTS = new Set<String>\{([^}]+)\}/, 'KvellDoor.cls')))).toEqual(writable);
        const paths = pairs(body(apex('KvellLocations'), /PATHS = new Map<String, String>\{([\s\S]+?)\};/, 'KvellLocations.cls'));
        expect(sorted(paths.map(([o]) => o))).toEqual(sorted([...writable, 'Kvell_Change__c']));
        // The records that say their location themselves, in both doors.
        const own = sorted(quoted(body(memoryDoor, /const OWN\s*= new Set\(\[([^\]]+)\]\)/, 'memoryDoor.js')));
        expect(sorted(paths.filter(([o, p]) => p === 'Center__c' && o !== 'Kvell_Change__c').map(([o]) => listOf[o]))).toEqual(own);
    });

    test('every list of what is read is the same: Salesforce\'s loader, the Kvell file in Apex and in the screens', () => {
        const loaded = sorted(Object.values(listOf).filter((l) => l !== RETIRED.list));
        const controller = apex('KvellController');
        const loader = controller.slice(controller.indexOf('records(Date fromDate'), controller.indexOf('applyChange('));
        expect(sorted([...loader.matchAll(/result\.put\('(\w+)'/g)].map((m) => m[1]))).toEqual(loaded);

        const fileApex = [...apex('KvellFile').matchAll(/'(\w+)' => new List<String>\{ '(\w+)'/g)].map((m) => [m[1], m[2]]);
        expect(sorted(fileApex.map(([l]) => l))).toEqual(sorted([...loaded, 'changes']));
        for (const [list, object] of fileApex) expect([list, object]).toEqual([list, list === 'changes' ? 'Kvell_Change__c' : Object.keys(listOf).find((o) => listOf[o] === list)]);

        const kvellFile = read('core/screens/lwc/kvellFile/kvellFile.ts');
        expect(sorted(quoted(body(kvellFile, /const READ\s*= \[([\s\S]+?)\];/, 'kvellFile.ts')))).toEqual(sorted([...loaded, 'changes', 'idLast'])); // idLast: the center's last ID number, read with the file's lists (FILE-21)
    });

    test('the screens\' kinds name the same objects and lists: kvellRecords, the Kvell file, the change words, the preview', () => {
        const objectOf = Object.fromEntries(pairs(body(read('core/screens/lwc/kvellRecords/kvellRecords.ts'), /const API_NAMES\s*= \{([\s\S]+?)\};/, 'kvellRecords.ts')));
        expect(sorted(Object.values(objectOf))).toEqual(writable.filter((o) => o !== RETIRED.object));
        const kindListOf = { ...Object.fromEntries(Object.entries(objectOf).map(([k, o]) => [k, listOf[o]])), [RETIRED.kind]: RETIRED.list };
        const agree = (where, kindToList) => {
            for (const [kind, list] of kindToList) expect([where, kind, list]).toEqual([where, kind, kindListOf[kind]]);
        };

        const fileLists = [...read('core/screens/lwc/kvellFile/kvellFile.ts').matchAll(/\{ list: '(\w+)', kind: '(\w+)'/g)].map((m) => [m[2], m[1]]);
        agree('kvellFile.ts LISTS', fileLists);
        expect(sorted(fileLists.map(([, l]) => l))).toEqual(sorted(Object.values(listOf).filter((l) => l !== RETIRED.list && !NOT_FILE_LISTS.includes(l))));

        const words = read('core/screens/lwc/kvellChangeWords/kvellChangeWords.ts');
        const held = pairs(body(words, /const HELD\s*= \{([\s\S]+?)\};/, 'kvellChangeWords.ts'));
        agree('kvellChangeWords.ts HELD', held); // the kinds a change's words look up by list; partial by design
        // Every kind a change can save alone has its history area; the links are saved with what they link.
        const areaKinds = pairs(body(words, /const AREAS\s*= \{([\s\S]+?)\};/, 'kvellChangeWords.ts')).map(([k]) => k);
        expect(sorted(areaKinds)).toEqual(sorted(Object.keys(kindListOf).filter((k) => !['roomAgeGroup', 'specialDayRoom'].includes(k))));

        // The preview's and the demo's tables hold only the kinds they write; they must pair them as the door does.
        agree('core/preview/asRecords.js', pairs(body(read('core/preview/asRecords.js'), /const LISTS\s*= \{([\s\S]+?)\};/, 'asRecords.js')).map(([l, k]) => [k, l]));
        for (const [object, list] of pairs(body(read('core/preview/testRecords.js'), /const LISTS\s*= \{([\s\S]+?)\};/, 'testRecords.js'))) {
            expect(['testRecords.js', object, list]).toEqual(['testRecords.js', object, listOf[object]]);
        }
        const demo = read('core/preview/demoRecords.js');
        const loads = [...body(demo, /const LOAD_ORDER\s*= \[([\s\S]+?)\n\];/, 'demoRecords.js').matchAll(/\['(\w+)', '(\w+)'\]/g)].map((m) => [m[2], m[1]]);
        expect(loads.length).toBeGreaterThan(10);
        agree('core/preview/demoRecords.js LOAD_ORDER', loads);
        // Of what the demo loads, those that say their location themselves, as the door's OWN says.
        const own = quoted(body(memoryDoor, /const OWN\s*= new Set\(\[([^\]]+)\]\)/, 'memoryDoor.js'));
        expect(sorted(quoted(body(demo, /const AT_A_LOCATION\s*= \[([^\]]+)\]/, 'demoRecords.js')))).toEqual(sorted(loads.map(([, l]) => l).filter((l) => own.includes(l))));
    });
});

describe('the areas of the history', () => {
    const field = read('salesforce/force-app/main/default/objects/Kvell_Change__c/fields/Area__c.field-meta.xml');
    const AREAS = [...field.matchAll(/<value>\s*<fullName>(\w+)<\/fullName>/g)].map((m) => m[1]);

    test('there are areas to check', () => {
        expect(AREAS.length).toBeGreaterThan(5);
    });

    test('both doors, the history\'s loader, the history screen and the change words name the same areas', () => {
        expect(sorted(quoted(body(apex('KvellDoor'), /AREAS = new Set<String>\{([^}]+)\}/, 'KvellDoor.cls')))).toEqual(sorted(AREAS));
        expect(sorted(quoted(body(apex('KvellController'), /HISTORY_AREAS = new Set<String>\{([^}]+)\}/, 'KvellController.cls')))).toEqual(sorted(AREAS));
        expect(sorted(quoted(body(read('core/door/host.ts'), /const AREAS\s*= \[([^\]]+)\]/, 'host.ts')))).toEqual(sorted(AREAS));
        // The history's chips, in the field's order.
        const chips = [...body(read('core/screens/lwc/kvellHistory/kvellHistory.ts'), /const AREAS\s*= \[([\s\S]+?)\n\];/, 'kvellHistory.ts').matchAll(/\['(\w+)',/g)].map((m) => m[1]);
        expect(chips).toEqual(AREAS);
        const words = read('core/screens/lwc/kvellChangeWords/kvellChangeWords.ts');
        expect(sorted(pairs(body(words, /const AREAS\s*= \{([\s\S]+?)\};/, 'kvellChangeWords.ts')).map(([, a]) => a))).toEqual(sorted(AREAS));
        // The notice of changes made elsewhere names each area's records, except Setup's, which it calls "changes to setup".
        const nouns = pairs(body(words, /const NOTICE_NOUNS\s*= \{([^}]+)\};/, 'kvellChangeWords.ts')).map(([a]) => a);
        expect(sorted(nouns)).toEqual(sorted(AREAS.filter((a) => a !== 'Setup')));
    });
});
