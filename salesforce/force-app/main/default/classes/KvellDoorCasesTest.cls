/**
 * Kvell's door cases against Salesforce's door (review R7): the table the in-memory door answers in
 * scripts/memoryDoor.test.js (core/door/cases/staticresources/KvellDoorCases.json, here the static
 * resource KvellDoorCases), sent to KvellDoor, so both record keepers are held to one contract. One
 * test method per case, so each has Salesforce's limits to itself. Dana's and Jordan's accounts alone are made once, for all of
 * them: Salesforce puts them back after each case. Every name is invented.
 *
 * As the table's runner does: the table's records are made, with the second location's when a case
 * says `also`; the `earlier` changes are sent by the admin named (u1 Dana, u2 Jordan); then `change`
 * by Dana, with `seen` from before the earlier changes ('start') or after them. Here:
 * - a table id becomes the Salesforce Id of the record made for it; one the table never made becomes
 *   an Id of the right kind that no record has; `$made.<ref>` is the record an earlier change made
 *   for that ref;
 * - records the table keeps at its one location are made at its first, as Salesforce needs;
 * - a record the case lists as `gone` is deleted outside Kvell, by the test itself, before the case;
 * - a message's "at 9:00 AM" (when someone saved) is compared without its time, which is the test's own;
 * - `set` changes fields of the table's records before they are made (a null leaves the field unset), and an id in
 *   the `fields` a case expects may be `$made.<ref>`, a record the last change or an earlier one made;
 * - `startLast` is the center's last ID number before the case (else the table's `last`, or `alsoLast` with `also`, or none when `empty`) and `last` what it is after,
 *   both in the series' record; a step's `idLast` is a Kvell file's last;
 * - `overseers` hold the Kvell Overseer permission set; `empty` makes no record at all;
 * - an earlier or final `send` is KvellController.sendMessages, its refusal read as the door's;
 * - `seen: 'same'` is the second the last earlier change saved its first record in;
 * - `history` is read from Kvell_Change__c, oldest first; `keepers.salesforce`, when a case gives
 *   it, replaces what this keeper must answer;
 * - `absent` is text no Kvell record holds after the case, in any text field, ignoring letter case (HIST-26).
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
        'dayChanges' => 'Kvell_Day_Change__c', 'meetings' => 'Kvell_Meeting__c',
        // Made only by a case's changes, never by the table, and read back in `fields`.
        'calendarEvents' => 'Kvell_Calendar_Event__c', 'messageTemplates' => 'Kvell_Message_Template__c', 'dailyCounts' => 'Kvell_Daily_Count__c'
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

    /** The two admins every case has. A case makes its own records, and gives the old permission itself, so it finds nothing of another's. */
    @TestSetup
    static void danaAndJordan() {
        admin('Dana');
        admin('Jordan');
    }

    /** The two by table id, those in `overseers` given the old permission too (before any Kvell record; MIXED_DML). */
    private static Map<String, User> admins(Set<String> overseers) {
        Map<String, User> byName = new Map<String, User>();
        for (User u : [SELECT Id, FirstName FROM User WHERE Username LIKE 'kvell.cases.%']) byName.put(u.FirstName, u);
        Assert.areEqual(new Set<String>{ 'Dana', 'Jordan' }, byName.keySet(), 'the two admins made for every case');
        Map<String, User> users = new Map<String, User>{ 'u1' => byName.get('Dana'), 'u2' => byName.get('Jordan') };
        for (String who : overseers) give(users.get(who), 'Kvell_Overseer');
        return users;
    }

    /** An admin with Kvell's permission set (made before any Kvell record; MIXED_DML). */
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
        }
        give(u, 'Kvell_Admin');
        return u;
    }

    private static void give(User u, String setName) {
        List<PermissionSet> found = [SELECT Id FROM PermissionSet WHERE Name = :setName];
        System.assertEquals(1, found.size(), 'missing permission set');
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = found[0].Id);
        }
    }

    /**
     * ACCESS-9: an admin like `firstName`'s, who also holds a permission set made for this test alone that may delete the
     * records `deleted` names (objects), for an earlier change marked `asRemover`: Kvell Admin has no delete right for
     * them, and is never widened. Made, as every user, outside the main transaction (MIXED_DML).
     */
    private static User remover(String firstName, Set<String> deleted) {
        User u = admin(firstName);
        System.runAs(new User(Id = UserInfo.getUserId())) {
            PermissionSet removes = new PermissionSet(Name = 'Kvell_Test_Remover_' + Math.abs(Crypto.getRandomInteger()), Label = 'Kvell test remover');
            insert removes;
            List<ObjectPermissions> rights = new List<ObjectPermissions>();
            for (String o : deleted) {
                rights.add(new ObjectPermissions(ParentId = removes.Id, SobjectType = o, PermissionsRead = true, PermissionsEdit = true, PermissionsDelete = true));
            }
            // A detail's rights need its master's read (a request's location) in the same set, once each.
            Set<String> masters = new Set<String>();
            for (String o : deleted) {
                for (Schema.SObjectField f : Schema.getGlobalDescribe().get(o).getDescribe().fields.getMap().values()) {
                    Schema.DescribeFieldResult d = f.getDescribe();
                    if (d.getRelationshipOrder() == null) continue;
                    for (Schema.SObjectType master : d.getReferenceTo()) {
                        String m = String.valueOf(master);
                        if (!deleted.contains(m)) masters.add(m);
                    }
                }
            }
            for (String m : masters) rights.add(new ObjectPermissions(ParentId = removes.Id, SobjectType = m, PermissionsRead = true));
            insert rights;
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = removes.Id);
        }
        return u;
    }

    /** The objects the `earlier` changes marked `asRemover` delete. */
    private static Set<String> removedBy(List<Object> earlier) {
        Set<String> deleted = new Set<String>();
        for (Object raw : earlier) {
            Map<String, Object> e = (Map<String, Object>) raw;
            if (e.get('asRemover') != true || !(e.get('change') instanceof Map<String, Object>)) continue;
            Object steps = ((Map<String, Object>) e.get('change')).get('steps');
            if (!(steps instanceof List<Object>)) continue;
            for (Object step : (List<Object>) steps) {
                Map<String, Object> st = (Map<String, Object>) step;
                if (st.get('op') == 'delete') deleted.add((String) st.get('o'));
            }
        }
        return deleted;
    }

    /** The table's records, and the second location's when `also`, each list in one save. */
    private static void makeRecords(Boolean also, Object edits) {
        for (String name : LISTS) {
            List<Object> rows = new List<Object>(listOf(table().get('records'), name));
            if (also) rows.addAll(listOf(table().get('also'), name));
            if (rows.isEmpty()) continue;
            List<SObject> records = new List<SObject>();
            List<String> tableIds = new List<String>();
            for (Object raw : rows) {
                Map<String, Object> fields = new Map<String, Object>((Map<String, Object>) raw);
                String tableId = (String) fields.remove('Id');
                tableIds.add(tableId);
                // `set` (edits here): fields of the table's records changed before the case (null leaves the field unset).
                Map<String, Object> changed = edits == null || ((Map<String, Object>) edits).get(name) == null ? null
                    : (Map<String, Object>) ((Map<String, Object>) ((Map<String, Object>) edits).get(name)).get(tableId);
                if (changed != null) {
                    for (String f : changed.keySet()) {
                        if (changed.get(f) == null) fields.remove(f);
                        else fields.put(f, changed.get(f));
                    }
                }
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
                // A location the case `set` keeps to the people chosen stays so (ACCESS-52).
                for (SObject center : records) if (center.get('Only_People_Chosen__c') != true) center.put('Only_People_Chosen__c', false);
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
        // The center's own words are text: "location" names a word there, not a record.
        if (key == 'words') return value;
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
        // 'id' exactly: Apex's == ignores case, and a record's own "Id" field is the file's, never translated.
        String kind = 'id'.equals(key) && o != null ? o : KIND_OF_KEY.get(key);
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
        // A date is the text the cases use ("2026-12-07"), a time likewise ("09:00:00"); other comparisons are unchanged.
        if (value instanceof Date) return String.valueOf((Date) value);
        if (value instanceof Time) {
            Time t = (Time) value;
            return String.valueOf(1000 + t.hour()).substring(1) + ':' + String.valueOf(1000 + t.minute()).substring(1) + ':' + String.valueOf(1000 + t.second()).substring(1);
        }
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

    /** '$last', '$first', '$<n>': the history entry an earlier change made. */
    private static String entry(String which, List<String> entries) {
        return which == '$last' ? entries[entries.size() - 1] : which == '$first' ? entries[0] : entries[Integer.valueOf(which.substring(1)) - 1];
    }

    /** One change sent by `by`: an Undo of an earlier entry, a Send (KvellController.sendMessages), or a change read at `seen`. */
    private static Map<String, Object> call(Map<String, Object> change, String seen, List<String> entries, User sender) {
        Map<String, Object> sent = change;
        if (change.get('undo') != null) {
            sent.put('undo', entry((String) change.get('undo'), entries));
        } else if (change.get('send') == null) {
            sent = new Map<String, Object>{ 'seen' => seen };
            sent.putAll(change);
        }
        Map<String, Object> answer;
        System.runAs(sender) {
            answer = sent.get('send') != null ? send(sent) : KvellDoor.apply(JSON.serialize(sent));
        }
        return answer;
    }

    /** A Send answered as the door answers: { ok: true, entryId }, or KvellController's refusal as { ok: false, kind: 'refused', message }. */
    private static Map<String, Object> send(Map<String, Object> change) {
        List<Id> messageIds = new List<Id>();
        for (Object id : (List<Object>) change.get('send')) messageIds.add((Id) id);
        try {
            KvellController.sendMessages(messageIds, (String) change.get('label'));
        } catch (AuraHandledException e) {
            return new Map<String, Object>{ 'ok' => false, 'kind' => 'refused', 'message' => e.getMessage() };
        }
        Kvell_Change__c last = [SELECT Id FROM Kvell_Change__c ORDER BY CreatedDate DESC, Id DESC LIMIT 1];
        return new Map<String, Object>{ 'ok' => true, 'entryId' => String.valueOf(last.Id) };
    }

    /** `seen: 'same'`: the second the last earlier change saved its first record in. */
    private static String sameSecond(List<String> entries) {
        Id last = entries[entries.size() - 1];
        Kvell_Change__c done = [SELECT Records__c FROM Kvell_Change__c WHERE Id = :last];
        Map<String, Object> first = (Map<String, Object>) ((List<Object>) JSON.deserializeUntyped(done.Records__c))[0];
        Id saved = (Id) String.valueOf(first.get('id'));
        SObject record = Database.query('SELECT LastModifiedDate FROM ' + String.valueOf(first.get('o')) + ' WHERE Id = :saved');
        return stamp((Datetime) record.get('LastModifiedDate'));
    }

    private static void playCase(Map<String, Object> c) {
        String name = (String) c.get('name');
        Set<String> overseers = new Set<String>();
        if (c.get('overseers') != null) {
            for (Object who : (List<Object>) c.get('overseers')) overseers.add((String) who);
        }
        Map<String, User> users = admins(overseers);
        List<Object> earlier = c.get('earlier') == null ? new List<Object>() : (List<Object>) c.get('earlier');
        // ACCESS-9: an earlier change that removes what Kvell Admin can't is sent by Dana's double, who also may.
        Set<String> deleted = removedBy(earlier);
        if (!deleted.isEmpty()) users.put('remover', remover('Dana', deleted));
        if (c.get('empty') != true) makeRecords(c.get('also') == true, c.get('set'));
        // The center's last ID number (DATA-64): `startLast`, else the table's `last` (`alsoLast` with a second location); none is kept for an empty case.
        Object startLast = c.get('startLast') != null ? c.get('startLast') : c.get('empty') == true ? 0 : c.get('also') == true ? table().get('alsoLast') : table().get('last');
        if (startLast != null && Decimal.valueOf(String.valueOf(startLast)) > 0) {
            insert new Kvell_Id_Series__c(Name = 'Center', Key__c = 'center', Last__c = Decimal.valueOf(String.valueOf(startLast)));
        }
        removeGone(c.get('gone'), c.get('also') == true);
        // What this keeper must answer: the case's own, or what it names for Salesforce on purpose.
        Map<String, Object> expected = new Map<String, Object>(c);
        Map<String, Object> keepers = (Map<String, Object>) c.get('keepers');
        if (keepers != null && keepers.get('salesforce') != null) expected.putAll((Map<String, Object>) keepers.get('salesforce'));
        Map<String, Object> answer;
        Integer changes = 0; // the earlier changes that aren't an Undo, each kept in the history
        Test.startTest();
        // What the admin read: after the table's records were saved (to the second, as Salesforce keeps it). A case waits only where
        // something compares the two: a change read from the start, an earlier change (an Undo asks what was saved since it), the newest record.
        Boolean fromStart = c.get('seen') == 'start';
        if (fromStart || !earlier.isEmpty() || c.get('madeAt') != null) nextSecond();
        String startSeen = stamp(Datetime.now());
        if (fromStart) nextSecond();
        List<String> entries = new List<String>();
        for (Object raw : earlier) {
            Map<String, Object> e = (Map<String, Object>) raw;
            Map<String, Object> change = (Map<String, Object>) translate(e.get('change'), null, null);
            if (change.get('undo') == null) changes++;
            User sender = e.get('asRemover') == true ? users.get('remover') : users.get((String) e.get('by'));
            Map<String, Object> done = call(change, stamp(Datetime.now().addMinutes(1)), entries, sender);
            Assert.areEqual(true, done.get('ok'), name + ': an earlier change: ' + done);
            entries.add((String) done.get('entryId'));
            if (done.get('ids') instanceof Map<String, Object>) {
                Map<String, Object> refs = (Map<String, Object>) done.get('ids');
                for (String ref : refs.keySet()) made.put(ref, (Id) refs.get(ref));
            }
        }
        String seen = c.get('seen') == 'start' ? startSeen : c.get('seen') == 'same' ? sameSecond(entries) : stamp(Datetime.now().addMinutes(1));
        answer = call((Map<String, Object>) translate(c.get('change'), null, null), seen, entries, users.get('u1'));
        Test.stopTest();
        // What the change itself made is named by its ref too ('$made.<ref>' in the fields a case expects).
        if (answer.get('ids') instanceof Map<String, Object>) {
            Map<String, Object> refs = (Map<String, Object>) answer.get('ids');
            for (String ref : refs.keySet()) made.put(ref, (Id) refs.get(ref));
        }

        Map<String, Object> wanted = (Map<String, Object>) expected.get('answer');
        for (String key : wanted.keySet()) {
            Assert.areEqual(withoutTime(wanted.get(key)), withoutTime(answer.get(key)), name + ': ' + key + '. The door answered ' + answer);
        }
        Map<String, Object> counts = (Map<String, Object>) expected.get('counts');
        if (counts != null) {
            for (String listName : counts.keySet()) {
                Assert.areEqual(counts.get(listName), Database.countQuery('SELECT COUNT() FROM ' + OBJECT_OF.get(listName)), name + ': how many ' + listName);
            }
        }
        Map<String, Object> fields = (Map<String, Object>) expected.get('fields');
        if (fields != null) {
            for (String listName : fields.keySet()) {
                Map<String, Object> byId = (Map<String, Object>) fields.get(listName);
                for (String tableId : byId.keySet()) {
                    Map<String, Object> want = (Map<String, Object>) byId.get(tableId);
                    String soql = 'SELECT ' + String.join(new List<String>(want.keySet()), ', ') + ' FROM ' + OBJECT_OF.get(listName);
                    Id one = tableId.startsWith('$made.') ? made.get(tableId.substringAfter('$made.')) : ids.get(tableId);
                    List<SObject> found = Database.query(tableId == '$only' ? soql : soql + ' WHERE Id = :one');
                    Assert.areEqual(1, found.size(), name + ': ' + listName + ' ' + tableId);
                    for (String f : want.keySet()) {
                        Assert.areEqual(plain(want.get(f)), plain(found[0].get(f)), name + ': ' + listName + ' ' + tableId + ' ' + f);
                    }
                }
            }
        }
        if (expected.get('last') != null) {
            // The last number made, kept in the series' record apart from every location.
            List<Kvell_Id_Series__c> series = [SELECT Last__c FROM Kvell_Id_Series__c];
            Assert.areEqual(Decimal.valueOf(String.valueOf(expected.get('last'))), series.isEmpty() || series[0].Last__c == null ? 0 : series[0].Last__c, name + ': the last ID number made');
        }
        List<Object> history = (List<Object>) expected.get('history');
        if (history != null) {
            // The whole history, oldest first, each entry holding what the case gives of it.
            List<Kvell_Change__c> kept = [SELECT Label__c, Area__c, Action__c, Undoes__c, Records__c, CreatedBy.FirstName FROM Kvell_Change__c ORDER BY CreatedDate, Id];
            Assert.areEqual(history.size(), kept.size(), name + ': how many history entries: ' + kept);
            for (Integer i = 0; i < kept.size(); i++) {
                Map<String, Object> want = (Map<String, Object>) history[i];
                Map<String, Object> have = new Map<String, Object>{
                    'label' => kept[i].Label__c, 'area' => kept[i].Area__c, 'action' => kept[i].Action__c, 'by' => kept[i].CreatedBy.FirstName,
                    'undoes' => kept[i].Undoes__c == null ? null : String.valueOf(kept[i].Undoes__c)
                };
                for (String key : want.keySet()) {
                    String at = name + ': history entry ' + (i + 1) + ', ' + key;
                    if (key == 'records') {
                        List<Object> wantRecords = (List<Object>) want.get(key);
                        List<Object> haveRecords = (List<Object>) JSON.deserializeUntyped(String.isBlank(kept[i].Records__c) ? '[]' : kept[i].Records__c);
                        Assert.areEqual(wantRecords.size(), haveRecords.size(), at);
                        for (Integer j = 0; j < wantRecords.size(); j++) {
                            Map<String, Object> w = (Map<String, Object>) wantRecords[j];
                            for (String field : w.keySet()) Assert.areEqual(w.get(field), ((Map<String, Object>) haveRecords[j]).get(field), at + ' ' + field);
                        }
                    } else if (key == 'undoes' && want.get(key) != null) {
                        Assert.areEqual(entry((String) want.get(key), entries), have.get(key), at);
                    } else {
                        Assert.areEqual(want.get(key), have.get(key), at);
                    }
                }
            }
        }
        if (expected.get('absent') != null) noneHolds((List<Object>) expected.get('absent'), name);
        if (c.get('madeAt') != null) {
            Id at = ids.get((String) c.get('madeAt'));
            Assert.areEqual(at, [SELECT Center__c FROM Kvell_Change__c ORDER BY CreatedDate DESC, Id DESC LIMIT 1].Center__c, name + ': the history entry\'s location');
            Assert.areEqual(at, [SELECT Center__c FROM Kvell_Age_Group__c ORDER BY CreatedDate DESC, Id DESC LIMIT 1].Center__c, name + ': the made record\'s location');
        }
        // A refusal leaves no history entry (HIST-6).
        if (answer.get('ok') != true) {
            Assert.areEqual(changes, [SELECT COUNT() FROM Kvell_Change__c WHERE Undoes__c = null], name + ': history after a refusal');
        }
    }

    private static final Set<Schema.DisplayType> TEXT_TYPES = new Set<Schema.DisplayType>{
        Schema.DisplayType.STRING, Schema.DisplayType.TEXTAREA, Schema.DisplayType.EMAIL, Schema.DisplayType.PHONE,
        Schema.DisplayType.PICKLIST, Schema.DisplayType.MULTIPICKLIST, Schema.DisplayType.URL, Schema.DisplayType.COMBOBOX
    };

    /** `absent`: no text field of any Kvell record (the history and the support log too) holds any of `texts`. */
    private static void noneHolds(List<Object> texts, String name) {
        for (Schema.SObjectType kind : Schema.getGlobalDescribe().values()) {
            String o = String.valueOf(kind);
            if (!o.startsWithIgnoreCase('Kvell_') || !o.endsWithIgnoreCase('__c')) continue;
            Schema.DescribeSObjectResult d = kind.getDescribe();
            if (d.isCustomSetting() || !d.isQueryable()) continue;
            List<String> fields = new List<String>();
            for (Schema.SObjectField f : d.fields.getMap().values()) {
                if (TEXT_TYPES.contains(f.getDescribe().getType())) fields.add(f.getDescribe().getName());
            }
            if (fields.isEmpty()) continue;
            for (SObject r : Database.query('SELECT ' + String.join(fields, ', ') + ' FROM ' + o)) {
                for (String f : fields) {
                    String value = r.get(f) == null ? null : String.valueOf(r.get(f));
                    if (value == null) continue;
                    for (Object text : texts) {
                        if (value.containsIgnoreCase((String) text)) Assert.fail(name + ': ' + o + '.' + f + ' still holds "' + text + '": ' + value);
                    }
                }
            }
        }
    }

    @IsTest
    static void everyCaseInTheTableHasItsTestHere() {
        Assert.areEqual(224, cases().size(), 'KvellDoorCases has a case with no test method here: add one for each new case');
        Assert.areEqual(40, fieldCases().size(), 'KvellDoorCases has a field case with no test method here: add one for each new field case');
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

    // HIST-8
    @IsTest
    static void case82() {
        play(81);
    }

    // HIST-8
    @IsTest
    static void case83() {
        play(82);
    }

    // HIST-8
    @IsTest
    static void case84() {
        play(83);
    }

    // MSG-12 HIST-8
    @IsTest
    static void case85() {
        play(84);
    }

    // MSG-12
    @IsTest
    static void case86() {
        play(85);
    }

    // ACCESS-43
    @IsTest
    static void case87() {
        play(86);
    }

    // ACCESS-43 HIST-8
    @IsTest
    static void case88() {
        play(87);
    }

    // ACCESS-48
    @IsTest
    static void case89() {
        play(88);
    }

    // ACCESS-48
    @IsTest
    static void case90() {
        play(89);
    }

    // ACCESS-48
    @IsTest
    static void case91() {
        play(90);
    }

    // FILE-5
    @IsTest
    static void case92() {
        play(91);
    }

    // FILE-5
    @IsTest
    static void case93() {
        play(92);
    }

    // HIST-3 TEACH-4
    @IsTest
    static void case94() {
        play(93);
    }

    // HIST-3
    @IsTest
    static void case95() {
        play(94);
    }

    // DATA-47 D177
    @IsTest
    static void case96() {
        play(95);
    }

    // HIST-22
    @IsTest
    static void case97() {
        play(96);
    }

    // HIST-22 ACCESS-47
    @IsTest
    static void case98() {
        play(97);
    }

    // ACCESS-3
    @IsTest
    static void case99() {
        play(98);
    }

    // ACCESS-3
    @IsTest
    static void case100() {
        play(99);
    }

    // DATA-62
    @IsTest
    static void case101() {
        play(100);
    }

    // DATA-62
    @IsTest
    static void case102() {
        play(101);
    }

    // DATA-62
    @IsTest
    static void case103() {
        play(102);
    }

    // ACCESS-48
    @IsTest
    static void case104() {
        play(103);
    }

    // HIST-8
    @IsTest
    static void case105() {
        play(104);
    }

    // HIST-8
    @IsTest
    static void case106() {
        play(105);
    }

    // HIST-8
    @IsTest
    static void case107() {
        play(106);
    }

    // DATA-64
    @IsTest
    static void case108() {
        play(107);
    }

    // DATA-64
    @IsTest
    static void case109() {
        play(108);
    }

    // DATA-64 DATA-65
    @IsTest
    static void case110() {
        play(109);
    }

    // DATA-64
    @IsTest
    static void case111() {
        play(110);
    }

    // DATA-64
    @IsTest
    static void case112() {
        play(111);
    }

    // DATA-64 HIST-2
    @IsTest
    static void case113() {
        play(112);
    }

    // DATA-65
    @IsTest
    static void case114() {
        play(113);
    }

    // DATA-65
    @IsTest
    static void case115() {
        play(114);
    }

    // DATA-65
    @IsTest
    static void case116() {
        play(115);
    }

    // DATA-65
    @IsTest
    static void case117() {
        play(116);
    }

    // DATA-65
    @IsTest
    static void case118() {
        play(117);
    }

    // DATA-65
    @IsTest
    static void case119() {
        play(118);
    }

    // DATA-65
    @IsTest
    static void case120() {
        play(119);
    }

    // DATA-65
    @IsTest
    static void case121() {
        play(120);
    }

    // DATA-66
    @IsTest
    static void case122() {
        play(121);
    }

    // DATA-66 DATA-64
    @IsTest
    static void case123() {
        play(122);
    }

    // DATA-66
    @IsTest
    static void case124() {
        play(123);
    }

    // DATA-66 DATA-65
    @IsTest
    static void case125() {
        play(124);
    }

    // FILE-21
    @IsTest
    static void case126() {
        play(125);
    }

    // FILE-21 DATA-65
    @IsTest
    static void case127() {
        play(126);
    }

    // DATA-64 FILE-21
    @IsTest
    static void case128() {
        play(127);
    }

    // DATA-64 FILE-21
    @IsTest
    static void case129() {
        play(128);
    }

    // DATA-64 FILE-21
    @IsTest
    static void case130() {
        play(129);
    }

    // DATA-64 FILE-21
    @IsTest
    static void case131() {
        play(130);
    }

    // DATA-64 FILE-21
    @IsTest
    static void case132() {
        play(131);
    }

    // DATA-64 FILE-21
    @IsTest
    static void case133() {
        play(132);
    }

    // DATA-64 FILE-21
    @IsTest
    static void case134() {
        play(133);
    }

    // HIST-25 HIST-26 HIST-27 HIST-30 DATA-67 ACCESS-52
    @IsTest
    static void case135() {
        play(134);
    }

    // ACCESS-52
    @IsTest
    static void case136() {
        play(135);
    }

    // ACCESS-52
    @IsTest
    static void case137() {
        play(136);
    }

    // HIST-25
    @IsTest
    static void case138() {
        play(137);
    }

    // HIST-25
    @IsTest
    static void case139() {
        play(138);
    }

    // HIST-25
    @IsTest
    static void case140() {
        play(139);
    }

    // HIST-25
    @IsTest
    static void case141() {
        play(140);
    }

    // HIST-25
    @IsTest
    static void case142() {
        play(141);
    }

    // HIST-25
    @IsTest
    static void case143() {
        play(142);
    }

    // HIST-25
    @IsTest
    static void case144() {
        play(143);
    }

    // HIST-28
    @IsTest
    static void case145() {
        play(144);
    }

    // HIST-28
    @IsTest
    static void case146() {
        play(145);
    }

    // HIST-28
    @IsTest
    static void case147() {
        play(146);
    }

    // HIST-29 DATA-67
    @IsTest
    static void case148() {
        play(147);
    }

    // HIST-29
    @IsTest
    static void case149() {
        play(148);
    }

    // HIST-29
    @IsTest
    static void case150() {
        play(149);
    }

    // DATA-67 ACCESS-52
    @IsTest
    static void case151() {
        play(150);
    }

    // DATA-67
    @IsTest
    static void case152() {
        play(151);
    }

    // HIST-30
    @IsTest
    static void case153() {
        play(152);
    }

    // DATA-67 HIST-29
    @IsTest
    static void case154() {
        play(153);
    }

    // HIST-30
    @IsTest
    static void case155() {
        play(154);
    }

    // HIST-26
    @IsTest
    static void case156() {
        play(155);
    }

    // HIST-30 HIST-27 HIST-28
    @IsTest
    static void case157() {
        play(156);
    }

    // HIST-27 HIST-32 HIST-28
    @IsTest
    static void case158() {
        play(157);
    }

    // HIST-32
    @IsTest
    static void case159() {
        play(158);
    }

    // HIST-26 HIST-32
    @IsTest
    static void case160() {
        play(159);
    }

    // HIST-26 HIST-27
    @IsTest
    static void case161() {
        play(160);
    }

    // HIST-26 HIST-27 HIST-30 HIST-32
    @IsTest
    static void case162() {
        play(161);
    }

    // HIST-30 HIST-33
    @IsTest
    static void case163() {
        play(162);
    }

    // HIST-30 HIST-32
    @IsTest
    static void case164() {
        play(163);
    }

    // HIST-30 HIST-32
    @IsTest
    static void case165() {
        play(164);
    }

    // HIST-30
    @IsTest
    static void case166() {
        play(165);
    }

    // HIST-30
    @IsTest
    static void case167() {
        play(166);
    }

    // HIST-30
    @IsTest
    static void case168() {
        play(167);
    }

    // HIST-26
    @IsTest
    static void case169() {
        play(168);
    }

    // HIST-30
    @IsTest
    static void case170() {
        play(169);
    }

    // HIST-30
    @IsTest
    static void case171() {
        play(170);
    }

    // HIST-32
    @IsTest
    static void case172() {
        play(171);
    }

    // HIST-34
    @IsTest
    static void case173() {
        play(172);
    }

    // HIST-34
    @IsTest
    static void case174() {
        play(173);
    }

    // HIST-34
    @IsTest
    static void case175() {
        play(174);
    }

    // HIST-30 HIST-34
    @IsTest
    static void case176() {
        play(175);
    }

    // HIST-28 HIST-30
    @IsTest
    static void case177() {
        play(176);
    }

    // HIST-30
    @IsTest
    static void case178() {
        play(177);
    }

    // HIST-34
    @IsTest
    static void case179() {
        play(178);
    }

    // HIST-34
    @IsTest
    static void case180() {
        play(179);
    }

    // HIST-26 HIST-27 HIST-34
    @IsTest
    static void case181() {
        play(180);
    }

    // HIST-35
    @IsTest
    static void case182() {
        play(181);
    }

    // HIST-35
    @IsTest
    static void case183() {
        play(182);
    }

    // HIST-35 ACT-75
    @IsTest
    static void case184() {
        play(183);
    }

    // HIST-35
    @IsTest
    static void case185() {
        play(184);
    }

    // HIST-35
    @IsTest
    static void case186() {
        play(185);
    }

    // HIST-35
    @IsTest
    static void case187() {
        play(186);
    }

    // HIST-35
    @IsTest
    static void case188() {
        play(187);
    }

    // HIST-35
    @IsTest
    static void case189() {
        play(188);
    }

    // HIST-16 R45 DATA-50
    @IsTest
    static void case190() {
        play(189);
    }

    // HIST-30
    @IsTest
    static void case191() {
        play(190);
    }

    // HIST-25 DATA-68
    @IsTest
    static void case192() {
        play(191);
    }

    // HIST-26 DATA-68
    @IsTest
    static void case193() {
        play(192);
    }

    // DATA-68 DATA-62
    @IsTest
    static void case194() {
        play(193);
    }

    // DATA-68 DATA-62
    @IsTest
    static void case195() {
        play(194);
    }

    // DATA-68
    @IsTest
    static void case196() {
        play(195);
    }

    // DATA-68 HIST-6
    @IsTest
    static void case197() {
        play(196);
    }

    // DATA-68 HIST-6
    @IsTest
    static void case198() {
        play(197);
    }

    @IsTest
    static void case199() {
        play(198);
    }

    @IsTest
    static void case200() {
        play(199);
    }

    @IsTest
    static void case201() {
        play(200);
    }

    @IsTest
    static void case202() {
        play(201);
    }

    @IsTest
    static void case203() {
        play(202);
    }

    @IsTest
    static void case204() {
        play(203);
    }

    @IsTest
    static void case205() {
        play(204);
    }

    @IsTest
    static void case206() {
        play(205);
    }

    @IsTest
    static void case207() {
        play(206);
    }

    @IsTest
    static void case208() {
        play(207);
    }

    @IsTest
    static void case209() {
        play(208);
    }

    @IsTest
    static void case210() {
        play(209);
    }

    @IsTest
    static void case211() {
        play(210);
    }

    @IsTest
    static void case212() {
        play(211);
    }

    @IsTest
    static void case213() {
        play(212);
    }

    @IsTest
    static void case214() {
        play(213);
    }

    @IsTest
    static void case215() {
        play(214);
    }

    @IsTest
    static void case216() {
        play(215);
    }

    @IsTest
    static void case217() {
        play(216);
    }

    @IsTest
    static void case218() {
        play(217);
    }

    @IsTest
    static void case219() {
        play(218);
    }

    @IsTest
    static void case220() {
        play(219);
    }

    @IsTest
    static void case221() {
        play(220);
    }

    @IsTest
    static void case222() {
        play(221);
    }

    @IsTest
    static void case223() {
        play(222);
    }

    @IsTest
    static void case224() {
        play(223);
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
    // DATA-47 DATA-63
    @IsTest
    static void field37() {
        playField(36);
    }

    // DATA-47 DATA-63
    @IsTest
    static void field38() {
        playField(37);
    }

    // DATA-47 DATA-68
    @IsTest
    static void field39() {
        playField(38);
    }

    // DATA-47 DATA-68
    @IsTest
    static void field40() {
        playField(39);
    }
}
