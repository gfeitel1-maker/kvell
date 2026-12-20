/**
 * Kvell's door cases against Salesforce's door (review R7): the table the in-memory door answers in
 * scripts/memoryDoor.test.js (core/door/cases/staticresources/KvellDoorCases.json, here the static
 * resource KvellDoorCases), sent to KvellDoor, so both record keepers are held to one contract. One
 * test method per case, so each has Salesforce's limits to itself. Every name is invented.
 *
 * As the table's runner does: the table's records are made, with the second location's when a case
 * says `also`; the `earlier` changes are sent by the admin named (u1 Dana, u2 Jordan); then `change`
 * by Dana, with `seen` from before the earlier changes ('start') or after them. Here:
 * - a table id becomes the Salesforce Id of the record made for it; one the table never made becomes
 *   an Id of the right kind that no record has; `$made.<ref>` is the record an earlier change made
 *   for that ref;
 * - records the table keeps at its one location are made at its first, as Salesforce needs;
 * - a record the case lists as `gone` is deleted outside Kvell, by the test itself, before the case;
 * - a message's "at 9:00 AM" (when someone saved) is compared without its time, which is the test's own.
 * The table's field cases (fieldNN plays field case NN - 1) are played the same way: Salesforce's own
 * field checks answer Kvell's field contract (core/door/fields.json, DATA-47).
 */
@IsTest
private class KvellDoorCasesTest {
    /** The table's lists, in the order their records can be made, and the object each holds. */
    private static final List<String> LISTS = new List<String>{
        'centers', 'ageGroups', 'rooms', 'roomAgeGroups', 'teachers', 'programs', 'programDays', 'specialDays',
        'specialDayRooms', 'usualBlocks', 'absences', 'covers', 'requests', 'messages', 'overrides', 'dayChanges', 'meetings'
    };
    private static final Map<String, String> OBJECT_OF = new Map<String, String>{
        'centers' => 'Kvell_Center__c', 'ageGroups' => 'Kvell_Age_Group__c', 'rooms' => 'Kvell_Room__c',
        'roomAgeGroups' => 'Kvell_Room_Age_Group__c', 'teachers' => 'Kvell_Teacher__c', 'programs' => 'Kvell_Program__c',
        'programDays' => 'Kvell_Program_Day__c', 'specialDays' => 'Kvell_Special_Day__c', 'specialDayRooms' => 'Kvell_Special_Day_Room__c',
        'usualBlocks' => 'Kvell_Usual_Block__c', 'absences' => 'Kvell_Absence__c', 'covers' => 'Kvell_Cover__c',
        'requests' => 'Kvell_Request__c', 'messages' => 'Kvell_Message__c', 'overrides' => 'Kvell_Override__c',
        'dayChanges' => 'Kvell_Day_Change__c', 'meetings' => 'Kvell_Meeting__c'
    };
    /** The lists whose records belong to a location by their own Center__c. */
    private static final Set<String> AT_LOCATION = new Set<String>{ 'ageGroups', 'rooms', 'teachers', 'programs', 'programDays', 'specialDays' };
    /** What kind of record a change's key names, for an id the table never made. */
    private static final Map<String, String> KIND_OF_KEY = new Map<String, String>{
        'teacherId' => 'Kvell_Teacher__c', 'standsInFor' => 'Kvell_Teacher__c', 'roomId' => 'Kvell_Room__c',
        'programId' => 'Kvell_Program__c', 'location' => 'Kvell_Center__c', 'Teacher__c' => 'Kvell_Teacher__c',
        'Room__c' => 'Kvell_Room__c', 'Program__c' => 'Kvell_Program__c', 'Age_Group__c' => 'Kvell_Age_Group__c'
    };

    private static Map<String, Object> loaded;
    private static Map<String, Id> ids = new Map<String, Id>(); // a table id -> the record made for it
    private static Map<String, Id> made = new Map<String, Id>(); // an earlier change's ref -> the record it made
    private static Integer nobody = 0;

    private static Map<String, Object> table() {
        if (loaded == null) {
            StaticResource file = [SELECT Body FROM StaticResource WHERE Name = 'KvellDoorCases' LIMIT 1];
            loaded = (Map<String, Object>) JSON.deserializeUntyped(file.Body.toString());
        }
        return loaded;
    }

    private static List<Object> cases() {
        return (List<Object>) table().get('cases');
    }

    /** The cases of Kvell's field contract (core/door/fields.json, DATA-47), answered on ok and kind. */
    private static List<Object> fieldCases() {
        return (List<Object>) table().get('fieldCases');
    }

    private static List<Object> listOf(Object lists, String name) {
        Object found = lists == null ? null : ((Map<String, Object>) lists).get(name);
        return found == null ? new List<Object>() : (List<Object>) found;
    }

    /** An admin with only Kvell's permission set (made before any Kvell record; MIXED_DML). */
    private static User admin(String firstName) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvdc', Email = 'kvell.cases@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = firstName,
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.cases.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            PermissionSet kvell = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'];
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = kvell.Id);
        }
        return u;
    }

    /** The table's records, and the second location's when `also`, each list in one save. */
    private static void makeRecords(Boolean also) {
        for (String name : LISTS) {
            List<Object> rows = new List<Object>(listOf(table().get('records'), name));
            if (also) rows.addAll(listOf(table().get('also'), name));
            if (rows.isEmpty()) continue;
            List<SObject> records = new List<SObject>();
            List<String> tableIds = new List<String>();
            for (Object raw : rows) {
                Map<String, Object> fields = new Map<String, Object>((Map<String, Object>) raw);
                tableIds.add((String) fields.remove('Id'));
                if (AT_LOCATION.contains(name) && !fields.containsKey('Center__c')) fields.put('Center__c', 'c1');
                for (String f : fields.keySet()) {
                    Object value = fields.get(f);
                    if (value instanceof String && ids.containsKey((String) value)) fields.put(f, ids.get((String) value));
                }
                if (name == 'roomAgeGroups') fields.put('Unique_Key__c', fields.get('Room__c') + ':' + fields.get('Age_Group__c'));
                if (name == 'specialDayRooms') fields.put('Unique_Key__c', fields.get('Special_Day__c') + ':' + fields.get('Room__c'));
                records.add((SObject) JSON.deserialize(JSON.serialize(fields), Type.forName(OBJECT_OF.get(name))));
            }
            insert records;
            // Every location opens to every admin, as in the in-memory door; Salesforce keeps a second
            // location to the people chosen as it is made (ACCESS-44), so it is opened after.
            if (name == 'centers') {
                for (SObject center : records) center.put('Only_People_Chosen__c', false);
                update records;
            }
            for (Integer i = 0; i < records.size(); i++) ids.put(tableIds[i], records[i].Id);
        }
    }

    /**
     * The case's `gone` records deleted outside Kvell (to the recycle bin): each is one of the table's
     * records, and nothing in the table points at it, as the Jest runner holds too.
     */
    private static void removeGone(Object gone, Boolean also) {
        if (gone == null) return;
        List<Object> rows = new List<Object>();
        for (String name : LISTS) {
            rows.addAll(listOf(table().get('records'), name));
            if (also) rows.addAll(listOf(table().get('also'), name));
        }
        List<Id> toDelete = new List<Id>();
        for (Object raw : (List<Object>) gone) {
            String tableId = (String) raw;
            if (!ids.containsKey(tableId)) Assert.fail('\'gone\' names ' + tableId + ', which isn\'t one of the table\'s records.');
            for (Object row : rows) {
                Map<String, Object> fields = (Map<String, Object>) row;
                if (fields.get('Id') != tableId && fields.values().contains(tableId)) {
                    Assert.fail('\'gone\' names ' + tableId + ', which ' + fields.get('Id') + ' points at.');
                }
            }
            toDelete.add(ids.get(tableId));
        }
        Database.delete(toDelete);
    }

    /** A change from the table, its ids made Salesforce's. */
    private static Object translate(Object value, String key, String o) {
        if (value instanceof Map<String, Object>) {
            Map<String, Object> m = (Map<String, Object>) value;
            String within = m.get('o') instanceof String ? (String) m.get('o') : o;
            Map<String, Object> out = new Map<String, Object>();
            for (String k : m.keySet()) out.put(k, translate(m.get(k), k, within));
            return out;
        }
        if (value instanceof List<Object>) {
            List<Object> out = new List<Object>();
            for (Object v : (List<Object>) value) out.add(translate(v, key, o));
            return out;
        }
        if (!(value instanceof String)) return value;
        String s = (String) value;
        if (s.startsWith('$made.')) {
            if (!made.containsKey(s.substringAfter('$made.'))) Assert.fail('No earlier change made ' + s + '.');
            return made.get(s.substringAfter('$made.'));
        }
        if (ids.containsKey(s)) return ids.get(s);
        String kind = key == 'id' && o != null ? o : KIND_OF_KEY.get(key);
        if (kind == null) return s;
        // An id the table never made: an Id of that kind that no record has.
        nobody++;
        return Schema.getGlobalDescribe().get(kind).getDescribe().getKeyPrefix() + String.valueOf(nobody).leftPad(12, '0');
    }

    private static String stamp(Datetime at) {
        return JSON.serialize(at).replace('"', '');
    }

    /** Salesforce keeps when a record changed to the second: wait for the next one. */
    private static void nextSecond() {
        Long second = Datetime.now().getTime() / 1000;
        while (Datetime.now().getTime() / 1000 == second) {
            continue;
        }
    }

    private static Object withoutTime(Object message) {
        return message instanceof String ? ((String) message).replaceAll('at \\d{1,2}:\\d{2} [AP]M', 'at <time>') : message;
    }

    /** A value as the table would write it: numbers plainly, ids as the table's own. */
    private static Object plain(Object value) {
        if (value instanceof Integer || value instanceof Long || value instanceof Decimal) {
            return Decimal.valueOf(String.valueOf(value)).stripTrailingZeros().toPlainString();
        }
        if (value instanceof Id) value = String.valueOf(value);
        if (value instanceof String) {
            List<String> parts = new List<String>();
            for (String part : ((String) value).split(':')) {
                String tableId = part;
                for (String key : ids.keySet()) if (String.valueOf(ids.get(key)) == part) tableId = key;
                parts.add(tableId);
            }
            return String.join(parts, ':');
        }
        return value;
    }

    private static void play(Integer index) {
        playCase((Map<String, Object>) cases()[index]);
    }

    private static void playField(Integer index) {
        playCase((Map<String, Object>) fieldCases()[index]);
    }

    private static void playCase(Map<String, Object> c) {
        String name = (String) c.get('name');
        Map<String, User> users = new Map<String, User>{ 'u1' => admin('Dana'), 'u2' => admin('Jordan') };
        makeRecords(c.get('also') == true);
        removeGone(c.get('gone'), c.get('also') == true);
        List<Object> earlier = c.get('earlier') == null ? new List<Object>() : (List<Object>) c.get('earlier');
        Map<String, Object> answer;
        Test.startTest();
        // What the admin read: after the table's records were saved (to the second, as Salesforce keeps it).
        nextSecond();
        String startSeen = stamp(Datetime.now());
        if (!earlier.isEmpty()) nextSecond();
        List<String> entries = new List<String>();
        for (Object raw : earlier) {
            Map<String, Object> e = (Map<String, Object>) raw;
            Map<String, Object> change = new Map<String, Object>{ 'seen' => stamp(Datetime.now().addMinutes(1)) };
            change.putAll((Map<String, Object>) translate(e.get('change'), null, null));
            Map<String, Object> done;
            System.runAs(users.get((String) e.get('by'))) {
                done = KvellDoor.apply(JSON.serialize(change));
            }
            Assert.areEqual(true, done.get('ok'), name + ': an earlier change: ' + done);
            entries.add((String) done.get('entryId'));
            if (done.get('ids') instanceof Map<String, Object>) {
                Map<String, Object> refs = (Map<String, Object>) done.get('ids');
                for (String ref : refs.keySet()) made.put(ref, (Id) refs.get(ref));
            }
        }
        Map<String, Object> change = (Map<String, Object>) translate(c.get('change'), null, null);
        if (change.get('undo') != null) {
            String undo = (String) change.get('undo');
            change.put('undo', undo == '$last' ? entries[entries.size() - 1] : undo == '$first' ? entries[0] : entries[Integer.valueOf(undo.substring(1)) - 1]);
        } else {
            Map<String, Object> sent = new Map<String, Object>{ 'seen' => c.get('seen') == 'start' ? startSeen : stamp(Datetime.now().addMinutes(1)) };
            sent.putAll(change);
            change = sent;
        }
        System.runAs(users.get('u1')) {
            answer = KvellDoor.apply(JSON.serialize(change));
        }
        Test.stopTest();

        Map<String, Object> wanted = (Map<String, Object>) c.get('answer');
        for (String key : wanted.keySet()) {
            Assert.areEqual(withoutTime(wanted.get(key)), withoutTime(answer.get(key)), name + ': ' + key + '. The door answered ' + answer);
        }
        Map<String, Object> counts = (Map<String, Object>) c.get('counts');
        if (counts != null) {
            for (String listName : counts.keySet()) {
                Assert.areEqual(counts.get(listName), Database.countQuery('SELECT COUNT() FROM ' + OBJECT_OF.get(listName)), name + ': how many ' + listName);
            }
        }
        Map<String, Object> fields = (Map<String, Object>) c.get('fields');
        if (fields != null) {
            for (String listName : fields.keySet()) {
                Map<String, Object> byId = (Map<String, Object>) fields.get(listName);
                for (String tableId : byId.keySet()) {
                    Map<String, Object> want = (Map<String, Object>) byId.get(tableId);
                    String soql = 'SELECT ' + String.join(new List<String>(want.keySet()), ', ') + ' FROM ' + OBJECT_OF.get(listName);
                    Id one = ids.get(tableId);
                    List<SObject> found = Database.query(tableId == '$only' ? soql : soql + ' WHERE Id = :one');
                    Assert.areEqual(1, found.size(), name + ': ' + listName + ' ' + tableId);
                    for (String f : want.keySet()) {
                        Assert.areEqual(plain(want.get(f)), plain(found[0].get(f)), name + ': ' + listName + ' ' + tableId + ' ' + f);
                    }
                }
            }
        }
        if (c.get('madeAt') != null) {
            Id at = ids.get((String) c.get('madeAt'));
            Assert.areEqual(at, [SELECT Center__c FROM Kvell_Change__c ORDER BY CreatedDate DESC, Id DESC LIMIT 1].Center__c, name + ': the history entry\'s location');
            Assert.areEqual(at, [SELECT Center__c FROM Kvell_Age_Group__c ORDER BY CreatedDate DESC, Id DESC LIMIT 1].Center__c, name + ': the made record\'s location');
        }
        // A refusal leaves no history entry (HIST-6).
        if (answer.get('ok') != true) {
            Assert.areEqual(earlier.size(), [SELECT COUNT() FROM Kvell_Change__c WHERE Undoes__c = null], name + ': history after a refusal');
        }
    }

    @IsTest
    static void everyCaseInTheTableHasItsTestHere() {
        Assert.areEqual(81, cases().size(), 'KvellDoorCases has a case with no test method here: add one for each new case');
        Assert.areEqual(36, fieldCases().size(), 'KvellDoorCases has a field case with no test method here: add one for each new field case');
    }

    @IsTest
    static void case01() {
        play(0);
    }

    @IsTest
    static void case02() {
        play(1);
    }

    @IsTest
    static void case03() {
        play(2);
    }

    @IsTest
    static void case04() {
        play(3);
    }

    @IsTest
    static void case05() {
        play(4);
    }

    @IsTest
    static void case06() {
        play(5);
    }

    @IsTest
    static void case07() {
        play(6);
    }

    @IsTest
    static void case08() {
        play(7);
    }

    @IsTest
    static void case09() {
        play(8);
    }

    @IsTest
    static void case10() {
        play(9);
    }

    @IsTest
    static void case11() {
        play(10);
    }

    @IsTest
    static void case12() {
        play(11);
    }

    @IsTest
    static void case13() {
        play(12);
    }

    @IsTest
    static void case14() {
        play(13);
    }

    @IsTest
    static void case15() {
        play(14);
    }

    @IsTest
    static void case16() {
        play(15);
    }

    @IsTest
    static void case17() {
        play(16);
    }

    @IsTest
    static void case18() {
        play(17);
    }

    @IsTest
    static void case19() {
        play(18);
    }

    @IsTest
    static void case20() {
        play(19);
    }

    @IsTest
    static void case21() {
        play(20);
    }

    @IsTest
    static void case22() {
        play(21);
    }

    @IsTest
    static void case23() {
        play(22);
    }

    @IsTest
    static void case24() {
        play(23);
    }

    @IsTest
    static void case25() {
        play(24);
    }

    @IsTest
    static void case26() {
        play(25);
    }

    @IsTest
    static void case27() {
        play(26);
    }

    @IsTest
    static void case28() {
        play(27);
    }

    @IsTest
    static void case29() {
        play(28);
    }

    @IsTest
    static void case30() {
        play(29);
    }

    @IsTest
    static void case31() {
        play(30);
    }

    @IsTest
    static void case32() {
        play(31);
    }

    @IsTest
    static void case33() {
        play(32);
    }

    @IsTest
    static void case34() {
        play(33);
    }

    @IsTest
    static void case35() {
        play(34);
    }

    @IsTest
    static void case36() {
        play(35);
    }

    @IsTest
    static void case37() {
        play(36);
    }

    @IsTest
    static void case38() {
        play(37);
    }

    @IsTest
    static void case39() {
        play(38);
    }

    @IsTest
    static void case40() {
        play(39);
    }

    @IsTest
    static void case41() {
        play(40);
    }

    @IsTest
    static void case42() {
        play(41);
    }

    @IsTest
    static void case43() {
        play(42);
    }

    @IsTest
    static void case44() {
        play(43);
    }

    @IsTest
    static void case45() {
        play(44);
    }

    @IsTest
    static void case46() {
        play(45);
    }

    @IsTest
    static void case47() {
        play(46);
    }

    @IsTest
    static void case48() {
        play(47);
    }

    @IsTest
    static void case49() {
        play(48);
    }

    @IsTest
    static void case50() {
        play(49);
    }

    @IsTest
    static void case51() {
        play(50);
    }

    @IsTest
    static void case52() {
        play(51);
    }

    @IsTest
    static void case53() {
        play(52);
    }

    @IsTest
    static void case54() {
        play(53);
    }

    @IsTest
    static void case55() {
        play(54);
    }

    @IsTest
    static void case56() {
        play(55);
    }

    @IsTest
    static void case57() {
        play(56);
    }

    @IsTest
    static void case58() {
        play(57);
    }

    @IsTest
    static void case59() {
        play(58);
    }

    @IsTest
    static void case60() {
        play(59);
    }

    @IsTest
    static void case61() {
        play(60);
    }

    @IsTest
    static void case62() {
        play(61);
    }

    @IsTest
    static void case63() {
        play(62);
    }

    // ACT-83 DATA-48
    @IsTest
    static void case64() {
        play(63);
    }

    // ACT-83 DATA-48
    @IsTest
    static void case65() {
        play(64);
    }

    // DATA-48 HIST-21
    @IsTest
    static void case66() {
        play(65);
    }

    // HIST-16 R45 DATA-50
    @IsTest
    static void case67() {
        play(66);
    }

    // HIST-16 R45 DATA-50
    @IsTest
    static void case68() {
        play(67);
    }

    // ACT-7
    @IsTest
    static void case69() {
        play(68);
    }

    // ACT-7
    @IsTest
    static void case70() {
        play(69);
    }

    // ACT-7
    @IsTest
    static void case71() {
        play(70);
    }

    // ACT-7
    @IsTest
    static void case72() {
        play(71);
    }

    // HIST-3
    @IsTest
    static void case73() {
        play(72);
    }

    // HIST-4
    @IsTest
    static void case74() {
        play(73);
    }

    // HIST-4
    @IsTest
    static void case75() {
        play(74);
    }

    // HIST-8
    @IsTest
    static void case76() {
        play(75);
    }

    // HIST-2
    @IsTest
    static void case77() {
        play(76);
    }

    // HIST-2
    @IsTest
    static void case78() {
        play(77);
    }

    // HIST-3
    @IsTest
    static void case79() {
        play(78);
    }

    // HIST-2
    @IsTest
    static void case80() {
        play(79);
    }

    // HIST-2 CLOUD-7
    @IsTest
    static void case81() {
        play(80);
    }

    // DATA-47
    @IsTest
    static void field01() {
        playField(0);
    }

    // DATA-47
    @IsTest
    static void field02() {
        playField(1);
    }

    // DATA-47
    @IsTest
    static void field03() {
        playField(2);
    }

    // DATA-47
    @IsTest
    static void field04() {
        playField(3);
    }

    // DATA-47
    @IsTest
    static void field05() {
        playField(4);
    }

    // DATA-47
    @IsTest
    static void field06() {
        playField(5);
    }

    // DATA-47
    @IsTest
    static void field07() {
        playField(6);
    }

    // DATA-47
    @IsTest
    static void field08() {
        playField(7);
    }

    // DATA-47
    @IsTest
    static void field09() {
        playField(8);
    }

    // DATA-47
    @IsTest
    static void field10() {
        playField(9);
    }

    // DATA-47
    @IsTest
    static void field11() {
        playField(10);
    }

    // DATA-47
    @IsTest
    static void field12() {
        playField(11);
    }

    // DATA-47
    @IsTest
    static void field13() {
        playField(12);
    }

    // DATA-47
    @IsTest
    static void field14() {
        playField(13);
    }

    // DATA-47
    @IsTest
    static void field15() {
        playField(14);
    }

    // DATA-47
    @IsTest
    static void field16() {
        playField(15);
    }

    // DATA-47
    @IsTest
    static void field17() {
        playField(16);
    }

    // DATA-47
    @IsTest
    static void field18() {
        playField(17);
    }

    // DATA-47
    @IsTest
    static void field19() {
        playField(18);
    }

    // DATA-47
    @IsTest
    static void field20() {
        playField(19);
    }

    // DATA-47
    @IsTest
    static void field21() {
        playField(20);
    }

    // DATA-47
    @IsTest
    static void field22() {
        playField(21);
    }

    // DATA-47
    @IsTest
    static void field23() {
        playField(22);
    }

    // DATA-47
    @IsTest
    static void field24() {
        playField(23);
    }

    // DATA-47
    @IsTest
    static void field25() {
        playField(24);
    }

    // DATA-47
    @IsTest
    static void field26() {
        playField(25);
    }

    // DATA-47
    @IsTest
    static void field27() {
        playField(26);
    }

    // DATA-47
    @IsTest
    static void field28() {
        playField(27);
    }

    // DATA-47
    @IsTest
    static void field29() {
        playField(28);
    }

    // DATA-47
    @IsTest
    static void field30() {
        playField(29);
    }

    // DATA-47
    @IsTest
    static void field31() {
        playField(30);
    }

    // DATA-47
    @IsTest
    static void field32() {
        playField(31);
    }

    // DATA-47
    @IsTest
    static void field33() {
        playField(32);
    }

    // DATA-47
    @IsTest
    static void field34() {
        playField(33);
    }

    // DATA-47
    @IsTest
    static void field35() {
        playField(34);
    }

    // DATA-47
    @IsTest
    static void field36() {
        playField(35);
    }
}
