/**
 * Kvell's access door cases against Salesforce's door (docs/engineering/access-salesforce.md, "The shared door cases"): the table
 * the other doors answer in scripts/accessDoor.test.js and core/engine/door/tests/access.rs
 * (core/door/cases/staticresources/KvellAccessDoorCases.json, here the static resource KvellAccessDoorCases), of a center moved
 * over to People and access and of one that isn't. One test method a case, each with Salesforce's limits to itself: caseNNN plays
 * case NNN, counted from 0 as the page counts them. Every name is invented.
 *
 * As the table's other runners do: the case's base is made, its `earlier` calls are made, then its `call`, whose whole answer is
 * compared; then what access holds when the case says (`access`), or that nothing at all changed (`unchanged`). Here:
 * - a table id becomes the Salesforce Id of the person or record made for it. One nothing was made for stays as it is: a part that
 *   is no location, a position, a let-in, a person with no account. An id Kvell makes (`new-1`) is whatever it made there, the
 *   same everywhere the table says it again, and a history entry's (`e1`) is only looked for;
 * - someone the table has as `left` has no Kvell Admin; the one who makes the call keeps it and is frozen, since without it
 *   Salesforce would refuse them before Kvell is asked. `overseers` hold Kvell Overseer too;
 * - a record of a teacher who isn't there is not made, nor looked for in a load, as Salesforce can't hold one; one that names no
 *   location is made at the only one; and what Salesforce requires and the table leaves out (NEEDED) is filled in;
 * - before the move, Salesforce shares as the table's old settings say. In a center moved over everyone the question opens a
 *   location to is shown it too, and what the old settings share is left, so whoever is refused is refused by the question;
 * - the moment is the table's, for the day and the access record, and a second later at each change. Salesforce's own clock can't
 *   be set, so a load's `now` is only there, and a change's `seen` is a minute from now;
 * - an `earlier` change to access is made and saved as People and access will make it, since that isn't built yet;
 * - an Undo names the last history entry an earlier call made; when none did, the access record's own last entry;
 * - `keepers.salesforce`, when a case gives it, replaces what this keeper must answer.
 */
@IsTest
private class KvellAccessDoorCasesTest {
    /** The cases Salesforce can't play, by why. */
    private static final Map<String, List<Integer>> NOT_PLAYED = new Map<String, List<Integer>>{
        'a record that belongs to no location, which Salesforce doesn\'t allow' => new List<Integer>{ 73, 74, 77 },
        'a new id already in use, but Salesforce or chance picks them' => new List<Integer>{ 110, 111, 188 },
        'a `record` that isn\'t a list; here it is records' => new List<Integer>{ 120 }
    };
    /** The cases among the first that call People and access itself, which waits for pull request 5 (KvellPeople). */
    private static final List<Integer> WAITING = new List<Integer>{ 20, 21, 22, 23, 24, 26, 55, 56, 62, 63, 65 };
    /** All of People and access, which waits for it too: from this case to this one, but for those not played. */
    private static final Integer WAITING_FROM = 127;
    private static final Integer WAITING_TO = 188;

    /** The table's lists, in the order their records can be made, and the object each holds. */
    private static final List<String> LISTS = new List<String>{ 'centers', 'rooms', 'teachers', 'usualBlocks' };
    private static final Map<String, String> OBJECT_OF = new Map<String, String>{
        'centers' => 'Kvell_Center__c', 'rooms' => 'Kvell_Room__c', 'teachers' => 'Kvell_Teacher__c', 'usualBlocks' => 'Kvell_Usual_Block__c'
    };
    /** What Salesforce requires of a record that the table's leave out. */
    private static final Map<String, Map<String, Object>> NEEDED = new Map<String, Map<String, Object>>{
        'Kvell_Center__c' => new Map<String, Object>{ 'Open_Time__c' => '07:00:00.000Z', 'Close_Time__c' => '18:00:00.000Z', 'Open_Weekdays__c' => 'Monday;Tuesday;Wednesday;Thursday;Friday' },
        'Kvell_Room__c' => new Map<String, Object>{ 'Child_Count__c' => 8 }
    };
    /** What the table's records say that a load doesn't read here: `limited` says the second, and nobody is told the others. */
    private static final Set<String> NOT_LOADED = new Set<String>{ 'Center__c', 'Only_People_Chosen__c', 'OwnerId' };
    /** The calls that only read, so the clock stays where it is. */
    private static final Set<String> READS = new Set<String>{ 'load', 'whoCanOpen' };

    private static Map<String, String> ids = new Map<String, String>(); // a table id -> the Salesforce Id, or the id Kvell made, it stands for
    private static Map<String, User> people = new Map<String, User>(); // by table id
    private static String lastEntry; // the history entry the last earlier change made

    // ---------- the base ----------

    private static Map<String, Object> mapOf(Object value) {
        return value == null ? new Map<String, Object>() : (Map<String, Object>) value;
    }

    private static List<Object> listOf(Object value) {
        return value == null ? new List<Object>() : (List<Object>) value;
    }

    /** An account for each of the base's users, `asker` the one who makes the call, made before any Kvell record (MIXED_DML). */
    private static void makePeople(Map<String, Object> base, String asker) {
        Map<String, Object> names = mapOf(base.get('users'));
        List<Object> left = listOf(base.get('left'));
        List<Object> overseers = listOf(base.get('overseers'));
        System.runAs(new User(Id = UserInfo.getUserId())) {
            Id standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1].Id;
            Map<String, Id> sets = new Map<String, Id>();
            for (PermissionSet s : [SELECT Id, Name FROM PermissionSet WHERE Name IN ('Kvell_Admin', 'Kvell_Overseer')]) sets.put(s.Name, s.Id);
            Assert.areEqual(2, sets.size(), 'missing permission set');
            for (String who : names.keySet()) {
                String name = (String) names.get(who);
                people.put(who, new User(
                    Alias = who.left(8), Email = 'kvell.' + who + '@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = name.substringBefore(' '),
                    LastName = name.substringAfter(' '), LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', ProfileId = standard,
                    TimeZoneSidKey = 'America/New_York', Username = 'kvell.access.cases.' + who + '.' + Crypto.getRandomInteger() + '@example.invalid'
                ));
            }
            insert people.values();
            List<PermissionSetAssignment> given = new List<PermissionSetAssignment>();
            for (String who : people.keySet()) {
                ids.put(who, String.valueOf(people.get(who).Id));
                if (left.contains(who) && who != asker) continue;
                given.add(new PermissionSetAssignment(AssigneeId = people.get(who).Id, PermissionSetId = sets.get('Kvell_Admin')));
                if (overseers.contains(who)) given.add(new PermissionSetAssignment(AssigneeId = people.get(who).Id, PermissionSetId = sets.get('Kvell_Overseer')));
            }
            insert given;
            if (left.contains(asker)) {
                Id frozen = people.get(asker).Id;
                UserLogin login = [SELECT Id FROM UserLogin WHERE UserId = :frozen];
                login.IsFrozen = true;
                update login;
            }
        }
    }

    /** These fields, with what Salesforce requires of the object that they leave out. */
    private static Map<String, Object> whole(String o, Map<String, Object> fields) {
        Map<String, Object> all = new Map<String, Object>();
        if (NEEDED.containsKey(o)) all.putAll(NEEDED.get(o));
        all.putAll(fields);
        return all;
    }

    /** The base's records, a center not moved over yet, each list in one save, and the people chosen for a location. */
    private static void makeRecords(Map<String, Object> base) {
        Map<String, Object> given = mapOf(base.get('records'));
        for (String listName : given.keySet()) Assert.isTrue(OBJECT_OF.containsKey(listName), 'the table holds ' + listName + ' now: say here how they are made');
        for (String listName : LISTS) {
            List<SObject> records = new List<SObject>();
            List<String> tableIds = new List<String>();
            for (Object raw : listOf(given.get(listName))) {
                Map<String, Object> fields = (Map<String, Object>) translated(raw);
                String tableId = (String) ((Map<String, Object>) raw).get('Id');
                fields.remove('Id');
                if (listName == 'usualBlocks' && !ids.containsKey((String) ((Map<String, Object>) raw).get('Teacher__c'))) continue; // of a teacher who isn't there
                if ((listName == 'rooms' || listName == 'teachers') && !fields.containsKey('Center__c')) {
                    Assert.areEqual(1, listOf(given.get('centers')).size(), 'a record says no location, and there are several');
                    fields.put('Center__c', ids.get((String) mapOf(listOf(given.get('centers'))[0]).get('Id')));
                }
                tableIds.add(tableId);
                records.add((SObject) JSON.deserialize(JSON.serialize(whole(OBJECT_OF.get(listName), fields)), Type.forName(OBJECT_OF.get(listName))));
            }
            if (records.isEmpty()) continue;
            List<Boolean> limited = new List<Boolean>();
            if (listName == 'centers') for (SObject c : records) limited.add(c.get('Only_People_Chosen__c') == true);
            insert records;
            for (Integer i = 0; i < records.size(); i++) ids.put(tableIds[i], String.valueOf(records[i].Id));
            if (listName != 'centers') continue;
            // Every location but the first starts kept to the people chosen (ACCESS-44), so each is put as the table has it after.
            List<Kvell_Center__c> asGiven = new List<Kvell_Center__c>();
            for (Integer i = 0; i < records.size(); i++) asGiven.add(new Kvell_Center__c(Id = records[i].Id, Only_People_Chosen__c = limited[i]));
            update asGiven;
        }
        List<Kvell_Center__Share> chosen = new List<Kvell_Center__Share>();
        for (Object pair : listOf(mapOf(base.get('state')).get('chosen'))) {
            chosen.add(shareOf(ids.get(((String) pair).substringBefore(' ')), ids.get(((String) pair).substringAfter(' '))));
        }
        insert chosen;
        Object idLast = mapOf(base.get('state')).get('idLast');
        if (idLast != null) insert new Kvell_Id_Series__c(Name = 'Center', Key__c = 'center', Last__c = Decimal.valueOf(String.valueOf(idLast)));
    }

    private static Kvell_Center__Share shareOf(String location, String person) {
        return new Kvell_Center__Share(ParentId = (Id) location, UserOrGroupId = (Id) person, RowCause = 'Chosen__c', AccessLevel = 'Edit');
    }

    /** Moves the center over when the base has `access`, whatever it holds, and shows everyone the question opens a location to that location. */
    private static void moveOver(Map<String, Object> state) {
        if (!state.containsKey('access')) return;
        Object access = translated(state.get('access'));
        if (access instanceof Map<String, Object>) {
            Object entries = ((Map<String, Object>) access).remove('record'); // kept apart, an entry a record
            Assert.isTrue(entries == null || (entries instanceof List<Object> && ((List<Object>) entries).isEmpty()), 'the base has access entries already: say here how they are made');
        }
        KvellTestAccess.past('insert', new Kvell_Access__c(Key__c = 'center', Body_1__c = JSON.serialize(access)));

        Set<String> locations = new Set<String>();
        Map<String, String> owners = new Map<String, String>();
        Set<String> shown = new Set<String>();
        for (Kvell_Center__c c : [SELECT Id, OwnerId FROM Kvell_Center__c]) {
            locations.add(String.valueOf(c.Id));
            shown.add(c.Id + ' ' + c.OwnerId); // who owns it is shown it as it is
        }
        for (Kvell_Center__Share s : [SELECT ParentId, UserOrGroupId FROM Kvell_Center__Share WHERE RowCause = 'Chosen__c']) shown.add(s.ParentId + ' ' + s.UserOrGroupId);
        Map<String, Object> center = KvellAccessStore.read();
        Map<String, Set<String>> open = KvellMay.whoOpens(KvellAccessNow.handedOver(center, KvellAccessNow.off(center)), locations, KvellAccessNow.day(center));
        List<Kvell_Center__Share> coming = new List<Kvell_Center__Share>();
        for (String location : locations) {
            for (String person : open.get(location)) if (!shown.contains(location + ' ' + person)) coming.add(shareOf(location, person));
        }
        insert coming;
    }

    // ---------- a call ----------

    /** What the table says, its ids Salesforce's, and what a step makes given what Salesforce requires. */
    private static Object translated(Object value) {
        if (value instanceof Map<String, Object>) {
            Map<String, Object> given = (Map<String, Object>) value;
            Map<String, Object> out = new Map<String, Object>();
            for (String key : given.keySet()) out.put(key, translated(given.get(key)));
            if (given.get('op') == 'create') out.put('fields', whole((String) given.get('o'), mapOf(out.get('fields'))));
            if (given.get('op') == 'fill') {
                for (Object one : listOf(out.get('records'))) ((Map<String, Object>) one).put('fields', whole((String) given.get('o'), mapOf(((Map<String, Object>) one).get('fields'))));
            }
            return out;
        }
        if (value instanceof List<Object>) {
            List<Object> out = new List<Object>();
            for (Object one : (List<Object>) value) out.add(translated(one));
            return out;
        }
        if (value instanceof String && ids.containsKey((String) value)) return ids.get((String) value);
        return value;
    }

    /** One call of the table, by the person it names: the answer as a screen is given it. */
    private static Map<String, Object> answerTo(Map<String, Object> call) {
        String what = (String) call.get('do');
        Map<String, Object> given = (Map<String, Object>) translated(mapOf(call.get('with')));
        if (!READS.contains(what)) KvellAccessNow.atInTest = KvellAccessNow.atInTest.addSeconds(1);
        if (what == 'changeAccess') return changedAccess(ids.get((String) call.get('by')), given);
        if (given.containsKey('seen')) given.put('seen', JSON.serialize(Datetime.now().addMinutes(1)).replace('"', ''));
        if (what == 'undo') given.put('undo', lastEntry != null ? lastEntry : String.valueOf([SELECT Id FROM Kvell_Access_Entry__c ORDER BY Seq__c DESC LIMIT 1].Id));
        Object answer;
        System.runAs(people.get((String) call.get('by'))) {
            if (what == 'load') {
                Date day = KvellAccessNow.moment().date();
                answer = KvellController.loadCenter(day, day, (String) given.get('location'), null);
            } else if (what == 'whoCanOpen') {
                try {
                    answer = KvellAccess.whoCanOpen((String) given.get('location'));
                } catch (AuraHandledException e) {
                    answer = new Map<String, Object>{ 'throws' => e.getMessage() };
                }
            } else {
                Assert.isTrue(what == 'change' || what == 'undo' || what == 'erase', 'no call here named ' + what);
                answer = KvellController.applyChange(JSON.serialize(given));
            }
        }
        return (Map<String, Object>) JSON.deserializeUntyped(JSON.serialize(answer));
    }

    /**
     * An earlier change to access, asked and saved under the lock. Its shares are left as they were, so what comes after it is
     * refused by the question and not because Salesforce no longer shows the location.
     */
    private static Map<String, Object> changedAccess(String asker, Map<String, Object> change) {
        Map<String, Object> center = KvellAccessStore.lock();
        List<Object> known = new List<Object>(); // who can sign in: a change is refused for anyone else
        for (User person : people.values()) known.add(new Map<String, Object>{ 'Id' => (String) person.Id });
        Map<String, Object> done = KvellMayChange.change(center, asker, change, new Map<String, Object>{
            'id' => EncodingUtil.convertToHex(Crypto.generateAesKey(128)), 'day' => KvellAccessNow.day(center),
            'at' => KvellAccessNow.moment().formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''), 'known' => known
        });
        if (done.get('ok') == true) KvellAccessStore.save((Map<String, Object>) done.get('center'));
        return new Map<String, Object>{ 'ok' => done.get('ok'), 'why' => done.get('why') };
    }

    // ---------- what is compared ----------

    /** The table's value and what Salesforce has, whole: the same fields and no other, a list in its order, capitals counting. */
    private static void same(Object want, Object got, String at) {
        if (want instanceof Map<String, Object>) {
            Assert.isTrue(got instanceof Map<String, Object>, at + ': ' + got);
            Map<String, Object> wanted = (Map<String, Object>) want;
            Map<String, Object> found = (Map<String, Object>) got;
            Assert.areEqual(wanted.keySet(), found.keySet(), at + ': its fields');
            for (String key : wanted.keySet()) same(wanted.get(key), found.get(key), at + ', ' + key);
        } else if (want instanceof List<Object>) {
            Assert.isTrue(got instanceof List<Object>, at + ': ' + got);
            List<Object> wanted = (List<Object>) want;
            List<Object> found = (List<Object>) got;
            Assert.areEqual(wanted.size(), found.size(), at + ': how many, in ' + found);
            for (Integer i = 0; i < wanted.size(); i++) same(wanted[i], found[i], at + ' ' + i);
        } else if (want instanceof String) {
            Assert.isTrue(got instanceof String, at + ': ' + got);
            String wanted = (String) want;
            if (Pattern.matches('new-\\d+', wanted) && !ids.containsKey(wanted)) meetNew(wanted, (String) got, at);
            String expected = ids.containsKey(wanted) ? ids.get(wanted) : wanted;
            Assert.isTrue(expected.equals((String) got), at + ': "' + got + '", not "' + expected + '"');
        } else {
            Assert.areEqual(JSON.serialize(want), JSON.serialize(got), at);
        }
    }

    /** An id Kvell or Salesforce made, met for the first time: one of theirs, and nothing else's. */
    private static void meetNew(String tableId, String made, String at) {
        Assert.isTrue(KvellLocations.idOf(made) != null || Pattern.matches('[0-9a-f]{32}', made), at + ': no id of a new thing: ' + made);
        Assert.isFalse(ids.values().contains(made), at + ': an id something else has: ' + made);
        ids.put(tableId, made);
    }

    /** A load's records: those the table gives that Salesforce can hold, in each what a load reads, and no others. */
    private static void sameRecords(Map<String, Object> want, Map<String, Object> got, String at) {
        for (String listName : got.keySet()) Assert.isTrue(want.containsKey(listName), at + ': ' + listName + ' is not in the table');
        for (String listName : want.keySet()) {
            List<Map<String, Object>> wanted = new List<Map<String, Object>>();
            for (Object one : listOf(want.get(listName))) {
                if (ids.containsKey((String) ((Map<String, Object>) one).get('Id'))) wanted.add((Map<String, Object>) one);
            }
            List<Object> found = listOf(got.get(listName)); // child counts aren't read here
            Assert.areEqual(wanted.size(), found.size(), at + ': how many ' + listName + ', in ' + found);
            for (Integer i = 0; i < wanted.size(); i++) {
                for (String field : wanted[i].keySet()) {
                    if (!NOT_LOADED.contains(field)) same(wanted[i].get(field), ((Map<String, Object>) found[i]).get(field), at + ', ' + listName + ' ' + i + ', ' + field);
                }
            }
        }
    }

    private static void sameAnswer(Map<String, Object> want, Map<String, Object> got, String what, String name) {
        Map<String, Object> wanted = want.clone();
        Map<String, Object> found = got.clone();
        String at = name + ': the answer ' + got;
        if (what == 'load') {
            Assert.isNotNull(found.remove('now'), at + ' says no time');
            wanted.remove('now');
            sameRecords((Map<String, Object>) wanted.remove('records'), (Map<String, Object>) found.remove('records'), name + ': the records');
        }
        if (what == 'whoCanOpen' && found.containsKey('people')) {
            // An org has admins of its own; the table's are those made here.
            List<Object> madeHere = new List<Object>();
            for (Object one : listOf(found.get('people'))) if (ids.values().contains((String) ((Map<String, Object>) one).get('id'))) madeHere.add(one);
            found.put('people', madeHere);
        }
        if (wanted.containsKey('entryId')) {
            wanted.remove('entryId');
            String made = (String) found.remove('entryId');
            Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Change__c WHERE Id = :made], at + ' names no history entry');
        }
        same(wanted, found, at);
    }

    /** What access holds, its `record` the entries in their order, as the table writes it. */
    private static Map<String, Object> accessKept() {
        Map<String, Object> kept = (Map<String, Object>) JSON.deserializeUntyped([SELECT Body_1__c FROM Kvell_Access__c].Body_1__c);
        List<Object> entries = new List<Object>();
        for (Kvell_Access_Entry__c e : [SELECT Body__c FROM Kvell_Access_Entry__c ORDER BY Seq__c]) entries.add(JSON.deserializeUntyped(e.Body__c));
        kept.put('record', entries);
        return kept;
    }

    /** Everything a call of the table could change, as text. */
    private static String everything() {
        return JSON.serialize(new List<Object>{
            [SELECT Body_1__c, Body_2__c FROM Kvell_Access__c], [SELECT Id FROM Kvell_Access_Entry__c ORDER BY Id],
            [SELECT Id, Name, OwnerId, Only_People_Chosen__c FROM Kvell_Center__c ORDER BY Id], [SELECT Id, UserOrGroupId FROM Kvell_Center__Share ORDER BY Id],
            [SELECT Id, Name FROM Kvell_Room__c ORDER BY Id], [SELECT Id, Name, Role__c, Employee_Number__c, Erased__c FROM Kvell_Teacher__c ORDER BY Id],
            [SELECT Id FROM Kvell_Change__c ORDER BY Id], [SELECT Last__c FROM Kvell_Id_Series__c]
        });
    }

    // ---------- a case ----------

    private static Map<String, Object> table() {
        return (Map<String, Object>) JSON.deserializeUntyped([SELECT Body FROM StaticResource WHERE Name = 'KvellAccessDoorCases' LIMIT 1].Body.toString());
    }

    private static void play(Integer index) {
        Map<String, Object> held = table();
        Map<String, Object> c = ((Map<String, Object>) ((List<Object>) held.get('cases'))[index]).clone();
        Map<String, Object> base = (Map<String, Object>) ((Map<String, Object>) held.get('bases')).get((String) c.get('base'));
        held = null; // large
        String name = index + ', ' + c.get('name');
        c.putAll(mapOf(mapOf(c.get('keepers')).get('salesforce')));
        Map<String, Object> state = (Map<String, Object>) base.get('state');
        KvellAccessNow.atInTest = Datetime.newInstance(Long.valueOf(String.valueOf(state.get('time'))));
        makePeople(base, (String) mapOf(c.get('call')).get('by'));
        makeRecords(base);
        moveOver(state);

        Test.startTest(); // the calls' own count of queries
        for (Object raw : listOf(c.get('earlier'))) {
            Map<String, Object> done = answerTo((Map<String, Object>) raw);
            Assert.areEqual(true, done.get('ok'), name + ': an earlier call: ' + done);
            if (done.containsKey('entryId')) lastEntry = (String) done.get('entryId');
            for (Object made : mapOf(done.get('ids')).values()) {
                Assert.isFalse(ids.containsKey('new-1'), name + ': the earlier calls make more than one record: say here which is which');
                ids.put('new-1', (String) made);
            }
        }
        String before = c.get('unchanged') == true ? everything() : null;
        Map<String, Object> call = (Map<String, Object>) c.get('call');
        Map<String, Object> answer = answerTo(call);
        Test.stopTest();

        sameAnswer((Map<String, Object>) c.get('answer'), answer, (String) call.get('do'), name);
        if (c.get('access') != null) same(c.get('access'), accessKept(), name + ': access');
        if (before != null) Assert.areEqual(before, everything(), name + ': something was changed');
    }

    @IsTest
    static void everyCaseInTheTableIsPlayedHereOrListed() {
        Assert.areEqual(189, ((List<Object>) table().get('cases')).size(), 'KvellAccessDoorCases has a case that is neither played nor listed here: add its method, or list it with why');
        Set<Integer> listed = new Set<Integer>(WAITING);
        for (List<Integer> some : NOT_PLAYED.values()) listed.addAll(some);
        for (Integer i = WAITING_FROM; i <= WAITING_TO; i++) listed.add(i);
        Assert.areEqual(79, listed.size(), 'the 110 others have a method each');
    }

    @IsTest
    static void case000() {
        play(0);
    }

    @IsTest
    static void case001() {
        play(1);
    }

    @IsTest
    static void case002() {
        play(2);
    }

    @IsTest
    static void case003() {
        play(3);
    }

    @IsTest
    static void case004() {
        play(4);
    }

    @IsTest
    static void case005() {
        play(5);
    }

    @IsTest
    static void case006() {
        play(6);
    }

    @IsTest
    static void case007() {
        play(7);
    }

    @IsTest
    static void case008() {
        play(8);
    }

    @IsTest
    static void case009() {
        play(9);
    }

    @IsTest
    static void case010() {
        play(10);
    }

    @IsTest
    static void case011() {
        play(11);
    }

    @IsTest
    static void case012() {
        play(12);
    }

    @IsTest
    static void case013() {
        play(13);
    }

    @IsTest
    static void case014() {
        play(14);
    }

    @IsTest
    static void case015() {
        play(15);
    }

    @IsTest
    static void case016() {
        play(16);
    }

    @IsTest
    static void case017() {
        play(17);
    }

    @IsTest
    static void case018() {
        play(18);
    }

    @IsTest
    static void case019() {
        play(19);
    }

    @IsTest
    static void case025() {
        play(25);
    }

    @IsTest
    static void case027() {
        play(27);
    }

    @IsTest
    static void case028() {
        play(28);
    }

    @IsTest
    static void case029() {
        play(29);
    }

    @IsTest
    static void case030() {
        play(30);
    }

    @IsTest
    static void case031() {
        play(31);
    }

    @IsTest
    static void case032() {
        play(32);
    }

    @IsTest
    static void case033() {
        play(33);
    }

    @IsTest
    static void case034() {
        play(34);
    }

    @IsTest
    static void case035() {
        play(35);
    }

    @IsTest
    static void case036() {
        play(36);
    }

    @IsTest
    static void case037() {
        play(37);
    }

    @IsTest
    static void case038() {
        play(38);
    }

    @IsTest
    static void case039() {
        play(39);
    }

    @IsTest
    static void case040() {
        play(40);
    }

    @IsTest
    static void case041() {
        play(41);
    }

    @IsTest
    static void case042() {
        play(42);
    }

    @IsTest
    static void case043() {
        play(43);
    }

    @IsTest
    static void case044() {
        play(44);
    }

    @IsTest
    static void case045() {
        play(45);
    }

    @IsTest
    static void case046() {
        play(46);
    }

    @IsTest
    static void case047() {
        play(47);
    }

    @IsTest
    static void case048() {
        play(48);
    }

    @IsTest
    static void case049() {
        play(49);
    }

    @IsTest
    static void case050() {
        play(50);
    }

    @IsTest
    static void case051() {
        play(51);
    }

    @IsTest
    static void case052() {
        play(52);
    }

    @IsTest
    static void case053() {
        play(53);
    }

    @IsTest
    static void case054() {
        play(54);
    }

    @IsTest
    static void case057() {
        play(57);
    }

    @IsTest
    static void case058() {
        play(58);
    }

    @IsTest
    static void case059() {
        play(59);
    }

    @IsTest
    static void case060() {
        play(60);
    }

    @IsTest
    static void case061() {
        play(61);
    }

    @IsTest
    static void case064() {
        play(64);
    }

    @IsTest
    static void case066() {
        play(66);
    }

    @IsTest
    static void case067() {
        play(67);
    }

    @IsTest
    static void case068() {
        play(68);
    }

    @IsTest
    static void case069() {
        play(69);
    }

    @IsTest
    static void case070() {
        play(70);
    }

    @IsTest
    static void case071() {
        play(71);
    }

    @IsTest
    static void case072() {
        play(72);
    }

    @IsTest
    static void case075() {
        play(75);
    }

    @IsTest
    static void case076() {
        play(76);
    }

    @IsTest
    static void case078() {
        play(78);
    }

    @IsTest
    static void case079() {
        play(79);
    }

    @IsTest
    static void case080() {
        play(80);
    }

    @IsTest
    static void case081() {
        play(81);
    }

    @IsTest
    static void case082() {
        play(82);
    }

    @IsTest
    static void case083() {
        play(83);
    }

    @IsTest
    static void case084() {
        play(84);
    }

    @IsTest
    static void case085() {
        play(85);
    }

    @IsTest
    static void case086() {
        play(86);
    }

    @IsTest
    static void case087() {
        play(87);
    }

    @IsTest
    static void case088() {
        play(88);
    }

    @IsTest
    static void case089() {
        play(89);
    }

    @IsTest
    static void case090() {
        play(90);
    }

    @IsTest
    static void case091() {
        play(91);
    }

    @IsTest
    static void case092() {
        play(92);
    }

    @IsTest
    static void case093() {
        play(93);
    }

    @IsTest
    static void case094() {
        play(94);
    }

    @IsTest
    static void case095() {
        play(95);
    }

    @IsTest
    static void case096() {
        play(96);
    }

    @IsTest
    static void case097() {
        play(97);
    }

    @IsTest
    static void case098() {
        play(98);
    }

    @IsTest
    static void case099() {
        play(99);
    }

    @IsTest
    static void case100() {
        play(100);
    }

    @IsTest
    static void case101() {
        play(101);
    }

    @IsTest
    static void case102() {
        play(102);
    }

    @IsTest
    static void case103() {
        play(103);
    }

    @IsTest
    static void case104() {
        play(104);
    }

    @IsTest
    static void case105() {
        play(105);
    }

    @IsTest
    static void case106() {
        play(106);
    }

    @IsTest
    static void case107() {
        play(107);
    }

    @IsTest
    static void case108() {
        play(108);
    }

    @IsTest
    static void case109() {
        play(109);
    }

    @IsTest
    static void case112() {
        play(112);
    }

    @IsTest
    static void case113() {
        play(113);
    }

    @IsTest
    static void case114() {
        play(114);
    }

    @IsTest
    static void case115() {
        play(115);
    }

    @IsTest
    static void case116() {
        play(116);
    }

    @IsTest
    static void case117() {
        play(117);
    }

    @IsTest
    static void case118() {
        play(118);
    }

    @IsTest
    static void case119() {
        play(119);
    }

    @IsTest
    static void case121() {
        play(121);
    }

    @IsTest
    static void case122() {
        play(122);
    }

    @IsTest
    static void case123() {
        play(123);
    }

    @IsTest
    static void case124() {
        play(124);
    }

    @IsTest
    static void case125() {
        play(125);
    }

    @IsTest
    static void case126() {
        play(126);
    }
}
