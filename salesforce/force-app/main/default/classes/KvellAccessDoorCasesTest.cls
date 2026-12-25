/**
 * Kvell's access door cases against Salesforce's door (docs/engineering/access-salesforce.md, "The shared door cases"): the table
 * the other doors answer in scripts/accessDoor.test.js and core/engine/door/tests/access.rs
 * (core/door/cases/staticresources/KvellAccessDoorCases.json, here the static resource KvellAccessDoorCases), of a center moved
 * over to People and access and of one that isn't. One test method a case, each with Salesforce's limits to itself: caseNNN plays
 * case NNN, counted from 0 as the page counts them. Every name is invented.
 *
 * As the table's other runners do: the case's base is made, its `earlier` calls are made, then its `call`, whose whole answer is
 * compared; then what access holds when the case says (`access`), or that nothing at all changed (`unchanged`), and always that the copy of
 * the access records is the records. Here:
 * - a table id becomes the Salesforce Id of the person or record made for it. One nothing was made for stays as it is: a part that
 *   is no location, a position, a let-in, a person with no account. An id Kvell makes (`new-1`) is whatever it made there, the
 *   same everywhere the table says it again, and a history entry's (`e1`) is only looked for;
 * - someone the table has as `left` has no Kvell Admin. Two keep it and are frozen: the one who makes the call, since without it
 *   Salesforce would refuse them before Kvell is asked, and one the access records don't list, since without it nothing would say
 *   they were ever Kvell's. In CLEARED_AWAY's base the one removed has none either,
 *   as a removal that finished leaves it: the case is that nothing waits. `overseers` hold today's all-locations permission too;
 * - a record of a teacher who isn't there is not made, nor looked for in a load, as Salesforce can't hold one; one that names no
 *   location is made at the only one; and what Salesforce requires and the table leaves out (NEEDED) is filled in;
 * - before the move, Salesforce shares as the table's old settings say. In a center moved over everyone the question opens a
 *   location to is shown it too, and what the old settings share is left, so whoever is refused is refused by the question;
 * - the moment is the table's, for the day and the access record, and a second later at each change. Salesforce's own clock can't
 *   be set, so a load's `now` is only there, and a change's `seen` is a minute from now, but LONG_AGO, which stays as it is;
 * - an `earlier` change to access is made by KvellPeople, and the shares it took are then put back, so that the question alone refuses what follows;
 * - the access page throws a refusal, as core/door/host.ts does, and gives a super admin one field more, `salesforce`: the refusal is
 *   compared as an answer, and that field on its own. Of `people`, an org's own admins are left out;
 * - an Undo names the entry of the base's own history it says (`history`, made after the move so its maker's save is allowed); else the
 *   last history entry an earlier call made, or in UNDOES_THE_OTHER the line that call left in the Undo's own department; when none did, the access
 *   record's own last entry;
 * - joining and taking apart are KvellOnePerson's, which says no history entry: an Undo after one names the newest line there is. `keeps`
 *   is compared with the records; of each history, that a line is there, whatever their order;
 * - when a job takes someone is kept as text, compared as what it says. A look for changes is asked by Salesforce's own clock, so its `now`
 *   is left out, and who asked, which no other keeper answers; and in TOLD_SINCE what the earlier calls told is put two minutes from now,
 *   after that call's `seen`; in READ_BETWEEN the call read after its base was made and before the earlier calls, a second apart, since a save keeps no more;
 * - `keepers.salesforce`, when a case gives it, replaces what this keeper must answer.
 */
@IsTest
private class KvellAccessDoorCasesTest {
    /** By base, whoever was removed and holds nothing of Kvell's any more. Elsewhere someone removed still does, so they are known by name. */
    private static final Map<String, String> CLEARED_AWAY = new Map<String, String>{ 'Ivy, one admin with two sign-ins, and someone removed' => 'gus' };
    /** The cases Salesforce can't play, by why. */
    private static final Map<String, List<Integer>> NOT_PLAYED = new Map<String, List<Integer>>{
        'a record that belongs to no location, which Salesforce doesn\'t allow' => new List<Integer>{ 73, 74, 77 },
        'a new id already in use, but Salesforce or chance picks them' => new List<Integer>{ 110, 111, 188 },
        'a `record` that isn\'t a list; here it is records' => new List<Integer>{ 120 },
        'who is joined kept as text; here it is records' => new List<Integer>{ 292, 293, 294 },
        'one job joined twice, which Salesforce refuses to save' => new List<Integer>{ 295, 296, 297 },
        'a day off with one of its two times alone, which Salesforce refuses to save' => new List<Integer>{ 351, 411, 412 },
        'a usual time moved to another teacher, which Salesforce doesn\'t allow' => new List<Integer>{ 409 },
        'who changed another job and when, which Salesforce says by a first name and its own clock (KvellAccessSavesTest has it)' => new List<Integer>{ 425 }
    };
    /** The cases whose earlier calls are refused, every one of them: what a refusal leaves is what they show. */
    private static final Set<Integer> REFUSED_BEFORE = new Set<Integer>{ 23, 24, 185, 186 };
    /** The cases about something changed since it was read: the call says it read when the table says, before anything here was saved, and not just now. */
    private static final Set<Integer> READ_BEFORE = new Set<Integer>{ 284, 328, 336, 387 };
    /** The cases where a teacher's times elsewhere changed since the call's records were read. */
    private static final Set<Integer> TOLD_SINCE = new Set<Integer>{ 388, 389, 391, 406 };
    /** The cases where the earlier calls tell nobody: a call here says it read a minute from now, so its being saved alone wouldn't show it. */
    private static final Set<Integer> TOLD_NOBODY = new Set<Integer>{ 407 };
    /** The cases where what an earlier call changed is what changed since the call's records were read. */
    private static final Set<Integer> READ_BETWEEN = new Set<Integer>{ 437, 438, 439, 457, 458, 459 };
    /** The cases that undo the newest line of the Undo's own department: the one an earlier call left there, whether or not it was made there. */
    private static final Set<Integer> UNDOES_THE_OTHER = new Set<Integer>{ 450, 462 };
    /** The cases of so many calls that their first two are made before the test's own count of queries starts. */
    private static final Set<Integer> STARTS_LATER = new Set<Integer>{ 450, 462 };

    /** The table's lists, in the order their records can be made, and the object each holds. */
    private static final List<String> LISTS = new List<String>{ 'centers', 'rooms', 'teachers', 'usualBlocks', 'absences', 'covers', 'dayChanges', 'requests', 'calendarEvents' };
    private static final Map<String, String> OBJECT_OF = new Map<String, String>{
        'centers' => 'Kvell_Center__c', 'rooms' => 'Kvell_Room__c', 'teachers' => 'Kvell_Teacher__c', 'usualBlocks' => 'Kvell_Usual_Block__c',
        'absences' => 'Kvell_Absence__c', 'covers' => 'Kvell_Cover__c', 'dayChanges' => 'Kvell_Day_Change__c',
        'requests' => 'Kvell_Request__c', 'calendarEvents' => 'Kvell_Calendar_Event__c'
    };
    /** What Salesforce requires of a record that the table's leave out. */
    private static final Map<String, Map<String, Object>> NEEDED = new Map<String, Map<String, Object>>{
        'Kvell_Center__c' => new Map<String, Object>{ 'Open_Time__c' => '07:00:00.000Z', 'Close_Time__c' => '18:00:00.000Z', 'Open_Weekdays__c' => 'Monday;Tuesday;Wednesday;Thursday;Friday' },
        'Kvell_Room__c' => new Map<String, Object>{ 'Child_Count__c' => 8 },
        'Kvell_Request__c' => new Map<String, Object>{ 'Source__c' => 'Paste' }
    };
    /** What the table's records say that a load doesn't read here: `limited` says the second, and nobody is told the others. */
    private static final Set<String> NOT_LOADED = new Set<String>{ 'Center__c', 'Only_People_Chosen__c', 'OwnerId' };
    /** What the table's usual blocks say, always as nothing, that no block here has. */
    private static final Set<String> NOT_FIELDS = new Set<String>{ 'Start_Date__c', 'End_Date__c' };
    /** The calls that only read, so the clock stays where it is. */
    private static final Set<String> READS = new Set<String>{ 'load', 'whoCanOpen', 'accessPage', 'findToErase', 'jobsOf', 'look' };

    /** The `seen` of a screen that read before anything here was saved. */
    private static final String LONG_AGO = '2000-01-01T00:00:00.000Z';

    /**
     * The bases whose people's accounts are made once, for every case; a base whose people are all among one of these takes them, and
     * any other makes its own. None is given a permission set there, and none is frozen: a case does both itself, for its own
     * people alone, so whoever holds Kvell Admin here is of that case.
     */
    private static final List<String> MADE_ONCE = new List<String>{ 'Oak', 'Ash', 'Rowan, names to erase', 'Yew, people removed', 'Holly' };

    private static Map<String, String> ids = new Map<String, String>(); // a table id -> the Salesforce Id, or the id Kvell made, it stands for
    private static Map<String, User> people = new Map<String, User>(); // by table id
    private static String lastEntry; // the history entry the last earlier change made
    private static Boolean readBefore = false; // whether the call under way is one of READ_BEFORE
    private static String readAt; // when the call under way read, in READ_BETWEEN
    private static Boolean undoesTheOther = false; // whether this case is in UNDOES_THE_OTHER

    // ---------- the base ----------

    private static Map<String, Object> mapOf(Object value) {
        return value == null ? new Map<String, Object>() : (Map<String, Object>) value;
    }

    private static List<Object> listOf(Object value) {
        return value == null ? new List<Object>() : (List<Object>) value;
    }

    @TestSetup
    static void accountsMadeOnce() {
        Map<String, Object> bases = mapOf(table().get('bases'));
        System.runAs(new User(Id = UserInfo.getUserId())) {
            List<User> all = new List<User>();
            for (Integer i = 0; i < MADE_ONCE.size(); i++) {
                Assert.isTrue(bases.containsKey(MADE_ONCE[i]), 'the table has no base ' + MADE_ONCE[i]);
                all.addAll(accountsOf(mapOf(bases.get(MADE_ONCE[i])), 'base' + i).values());
            }
            insert all;
        }
    }

    /** An account for each of the base's users, by table id and in the base's order, not saved yet; `tag` tells one base's from another's. */
    private static Map<String, User> accountsOf(Map<String, Object> base, String tag) {
        Map<String, Object> names = mapOf(base.get('users'));
        Id standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1].Id;
        Map<String, User> accounts = new Map<String, User>();
        for (String who : names.keySet()) {
            String name = (String) names.get(who);
            accounts.put(who, new User(
                Alias = who.left(8), Email = emailOf(base, who), EmailEncodingKey = 'UTF-8', FirstName = name.substringBefore(' '),
                LastName = name.substringAfter(' '), LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', ProfileId = standard,
                TimeZoneSidKey = 'America/New_York', Username = 'kvell.access.cases.' + tag + '.' + who + '.' + Crypto.getRandomInteger() + '@example.invalid'
            ));
        }
        return accounts;
    }

    /** The email the table says, where it says one. */
    private static String emailOf(Map<String, Object> base, String who) {
        Map<String, Object> emails = mapOf(base.get('emails'));
        return emails.containsKey(who) ? (String) emails.get(who) : 'kvell.' + who + '@example.invalid';
    }

    /** Accounts made once for all of the base's users, each of the same name and email, their ids in the base's order; null when no base in MADE_ONCE has them all. */
    private static Map<String, User> foundFor(Map<String, Object> base) {
        Map<String, Object> names = mapOf(base.get('users'));
        List<String> wanted = new List<String>(names.keySet());
        List<User> all = [SELECT Id, FirstName, LastName, Email, Username FROM User WHERE Username LIKE 'kvell.access.cases.base%' ORDER BY Id];
        for (Integer i = 0; i < MADE_ONCE.size(); i++) {
            Map<String, User> found = new Map<String, User>();
            for (User u : all) {
                if (found.size() == wanted.size()) break;
                String who = wanted[found.size()];
                if (u.Username.startsWith('kvell.access.cases.base' + i + '.' + who + '.') && (u.FirstName + ' ' + u.LastName).equals((String) names.get(who))
                    && emailOf(base, who).equals(u.Email)) found.put(who, u);
            }
            if (found.size() == wanted.size()) return found;
        }
        return null;
    }

    /** An account for each of the base's users, `asker` the one who makes the call and `clearedAway` given nothing (null for nobody), made before any Kvell record (MIXED_DML). */
    private static void makePeople(Map<String, Object> base, String asker, String clearedAway) {
        if (!mapOf(base.get('users')).containsKey(asker)) { // no user of the table's has an account all the same
            Map<String, Object> names = mapOf(base.get('users')).clone();
            names.put(asker, asker.capitalize() + ' Example');
            base = base.clone();
            base.put('users', names);
        }
        List<Object> left = listOf(base.get('left'));
        List<Object> overseers = listOf(base.get('overseers'));
        Set<String> frozen = new Set<String>(); // by table id
        for (Object one : left) if ((String) one == asker || isUnlisted(base, (String) one)) frozen.add((String) one);
        System.runAs(new User(Id = UserInfo.getUserId())) {
            Map<String, Id> sets = new Map<String, Id>();
            for (PermissionSet s : [SELECT Id, Name FROM PermissionSet WHERE Name IN ('Kvell_Admin', 'Kvell_Overseer')]) sets.put(s.Name, s.Id);
            Assert.areEqual(2, sets.size(), 'missing permission set');
            Map<String, User> madeOnce = foundFor(base);
            if (madeOnce != null) {
                people = madeOnce;
            } else {
                people = accountsOf(base, 'own');
                insert people.values();
            }
            List<PermissionSetAssignment> given = new List<PermissionSetAssignment>();
            for (String who : people.keySet()) {
                ids.put(who, String.valueOf(people.get(who).Id));
                if ((left.contains(who) && !frozen.contains(who)) || who == clearedAway) continue;
                given.add(new PermissionSetAssignment(AssigneeId = people.get(who).Id, PermissionSetId = sets.get('Kvell_Admin')));
                if (overseers.contains(who)) given.add(new PermissionSetAssignment(AssigneeId = people.get(who).Id, PermissionSetId = sets.get('Kvell_Overseer')));
            }
            insert given;
            Set<Id> accounts = new Set<Id>();
            for (String who : frozen) accounts.add(people.get(who).Id);
            List<UserLogin> logins = [SELECT Id FROM UserLogin WHERE UserId IN :accounts];
            Assert.areEqual(accounts.size(), logins.size(), 'a login for each account to freeze');
            for (UserLogin login : logins) login.IsFrozen = true;
            update logins;
        }
    }

    /** Whether this is someone the access records of a center moved over don't list as a user. */
    private static Boolean isUnlisted(Map<String, Object> base, String who) {
        Object access = mapOf(base.get('state')).get('access');
        if (!(access instanceof Map<String, Object>)) return false;
        for (Map<String, Object> user : KvellMay.records(((Map<String, Object>) access).get('users'))) if (who.equals(KvellMay.idOf(user.get('Id')))) return false;
        return true;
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
                for (String none : NOT_FIELDS) if (fields.get(none) == null) fields.remove(none);
                if (!ids.containsKey((String) ((Map<String, Object>) raw).get('OwnerId'))) fields.remove('OwnerId'); // owned by someone with no account here: whoever makes it owns it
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
        if (access instanceof Map<String, Object> && ((Map<String, Object>) access).get('leftOut') instanceof List<Object>) {
            // An org's own admins are strangers to a base that says who was left out, so they are left out of it too.
            Set<String> own = KvellAccessNow.known();
            own.removeAll(ids.values());
            for (String id : own) ((List<Object>) ((Map<String, Object>) access).get('leftOut')).add(id);
        }
        Object entries = access instanceof Map<String, Object> ? ((Map<String, Object>) access).remove('record') : null; // kept apart, an entry a record
        Assert.isTrue(entries == null || entries instanceof List<Object>, 'a record that is no list can\'t be kept here');
        KvellTestAccess.past('insert', new Kvell_Access__c(Key__c = 'center', Body_1__c = JSON.serialize(access)));
        Integer place = 0;
        for (Object one : listOf(entries)) {
            Kvell_Access_Entry__c entry = KvellAccessStore.entryFrom(new List<Object>{ one }); // as a change's is kept
            entry.Seq__c = place++;
            KvellTestAccess.past('insert', entry);
        }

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

    /** Who is joined, a record for each job, past the trigger. A person's key in the table stays as it is. */
    private static void makeJoined(Map<String, Object> state) {
        List<SObject> rows = new List<SObject>();
        for (Object raw : listOf(state.get('joined'))) {
            Map<String, Object> held = (Map<String, Object>) translated(raw);
            String person = (String) held.get('Person');
            ids.put(person, person);
            Object version = held.get('Taken') instanceof Map<String, Object> ? ((Map<String, Object>) held.get('Taken')).get('version') : null;
            String taken = held.get('Taken') == null || held.get('Taken') instanceof String ? (String) held.get('Taken') : JSON.serialize(held.get('Taken'));
            KvellTaken.Kept kept = taken == null ? null : KvellTaken.read(taken);
            rows.add(new Kvell_Person_Job__c(
                Person__c = person, Job__c = (String) held.get('Job'), By__c = (String) held.get('By'), At__c = (String) held.get('At'), Number__c = (String) held.get('Number'),
                Before__c = held.get('Before') == null ? null : JSON.serialize(held.get('Before')),
                Taken__c = taken, Length__c = taken == null ? null : taken.length(),
                Stretches__c = kept == null ? null : kept.mostInALoad(), Version__c = version instanceof Integer ? (Integer) version : null, Redo__c = (String) held.get('Redo'), Told__c = (String) held.get('Told')
            ));
        }
        if (!rows.isEmpty()) KvellTestAccess.past('insert', rows);
    }

    /** The changes the base's history holds, each by the person it names; an Undo names one by its table id. */
    private static void makeHistory(Map<String, Object> state, Boolean isErased) {
        for (Object raw : listOf(state.get('history'))) {
            Map<String, Object> held = (Map<String, Object>) translated(raw);
            Kvell_Change__c change = new Kvell_Change__c(
                Center__c = (Id) ((String) held.get('location')), Label__c = (String) held.get('label'), Area__c = (String) held.get('area'),
                Action__c = (String) held.get('action'), Records__c = JSON.serialize(held.get('records'))
            );
            System.runAs(people.get((String) ((Map<String, Object>) raw).get('byId'))) {
                insert change;
            }
            // After the records it changed were saved, for an undo of it. An erasure writes over it, which Salesforce refuses of a line made later than now.
            if (!isErased) Test.setCreatedDate(change.Id, Datetime.now().addMinutes(5));
            ids.put((String) ((Map<String, Object>) raw).get('id'), String.valueOf(change.Id));
        }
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
        Object sent = translated(call.get('with'));
        Map<String, Object> given = sent instanceof Map<String, Object> ? (Map<String, Object>) sent : new Map<String, Object>(); // a change to access may be sent as anything
        if (!READS.contains(what)) KvellAccessNow.atInTest = KvellAccessNow.atInTest.addSeconds(1);
        Boolean isAsGiven = readBefore || (what == 'changePerson' && given.get('seen') == null);
        if (given.containsKey('seen') && given.get('seen') != LONG_AGO && !isAsGiven) given.put('seen', JSON.serialize(Datetime.now().addMinutes(1)).replace('"', ''));
        if (readAt != null) given.put('seen', readAt);
        if (what == 'undo' && undoesTheOther) given.put('undo', newestAt((Id) ((String) given.get('location'))));
        else if (what == 'undo' && !ids.values().contains((String) given.get('undo'))) given.put('undo', lastEntry != null ? lastEntry : String.valueOf([SELECT Id FROM Kvell_Access_Entry__c ORDER BY Seq__c DESC LIMIT 1].Id));
        if (given.get('taken') instanceof List<Object>) sayMarks((List<Object>) given.get('taken'));
        Object answer;
        System.runAs(people.get((String) call.get('by'))) {
            if (what == 'load') {
                Date day = KvellAccessNow.moment().date();
                answer = KvellController.loadCenter(
                    given.get('from') == null ? day : Date.valueOf((String) given.get('from')), given.get('to') == null ? day : Date.valueOf((String) given.get('to')),
                    (String) given.get('location'), given.get('firstDay') == null ? null : Date.valueOf((String) given.get('firstDay'))
                );
                // A load here always has its days, and today stands in for none. The table's, with none, tells nothing of when anyone is elsewhere.
                if (given.get('from') == null || given.get('to') == null) {
                    for (String ofDays : new List<String>{ 'notHere', 'mayHaveChanged', 'redo' }) ((Map<String, Object>) answer).remove(ofDays);
                }
            } else if (what == 'look') {
                answer = KvellController.changesSince((String) given.get('since'), (String) given.get('location'));
            } else if (what == 'whoCanOpen') {
                try {
                    answer = KvellAccess.whoCanOpen((String) given.get('location'));
                } catch (AuraHandledException e) {
                    answer = new Map<String, Object>{ 'throws' => e.getMessage() };
                }
            } else if (what == 'accessPage') {
                try {
                    answer = KvellPeople.page();
                } catch (AuraHandledException e) {
                    answer = KvellAnswers.refused(e.getMessage());
                }
            } else if (what == 'findToErase') {
                try {
                    answer = KvellPeople.findToErase((String) given.get('name'), (String) given.get('number'));
                } catch (AuraHandledException e) {
                    answer = KvellAnswers.refused(e.getMessage());
                }
            } else if (what == 'jobsOf') {
                answer = KvellOnePerson.jobsOf((String) given.get('job'));
            } else if (what == 'changePerson') {
                answer = KvellOnePerson.change(given);
            } else if (what == 'changeAccess') {
                answer = KvellPeople.change(JSON.serialize(sent));
            } else {
                Assert.isTrue(what == 'change' || what == 'undo' || what == 'erase', 'no call here named ' + what);
                answer = KvellController.applyChange(JSON.serialize(given));
            }
        }
        return (Map<String, Object>) JSON.deserializeUntyped(JSON.serialize(answer));
    }

    /** The last line this location's history was given, but for the base's own. */
    private static String newestAt(Id location) {
        for (Kvell_Change__c line : [SELECT Id FROM Kvell_Change__c WHERE Center__c = :location ORDER BY CreatedDate DESC, Id DESC]) {
            if (!ids.values().contains(String.valueOf(line.Id))) return String.valueOf(line.Id);
        }
        Assert.fail('no call left a line there');
        return null;
    }

    /** Salesforce's load alone gives a mark with each job whose times are wanted, and takes it back with them (KvellElsewhereTest): the newest, here. */
    private static void sayMarks(List<Object> taken) {
        Map<String, Integer> marks = new Map<String, Integer>();
        for (Kvell_Person_Job__c row : [SELECT Job__c, Marks__c FROM Kvell_Person_Job__c WHERE Marks__c != null]) marks.put(row.Job__c, row.Marks__c.intValue());
        for (Object one : taken) {
            Object job = one instanceof Map<String, Object> ? ((Map<String, Object>) one).get('teacherId') : null;
            if (job instanceof String && marks.containsKey((String) job)) ((Map<String, Object>) one).put('mark', marks.get((String) job));
        }
    }

    /**
     * An earlier call. The shares a change to access took are put back, so what comes after it is refused by the question and not
     * because Salesforce no longer shows the location. Its second save, of someone's permission sets, comes only once the calls are over.
     */
    private static Map<String, Object> earlierAnswerTo(Map<String, Object> call) {
        if (call.get('do') != 'changeAccess') return answerTo(call);
        List<Kvell_Center__Share> before = chosenShares();
        Map<String, Object> done = answerTo(call);
        Set<String> still = new Set<String>();
        for (Kvell_Center__Share s : chosenShares()) still.add(s.ParentId + ' ' + s.UserOrGroupId);
        List<Kvell_Center__Share> back = new List<Kvell_Center__Share>();
        for (Kvell_Center__Share s : before) {
            if (!still.contains(s.ParentId + ' ' + s.UserOrGroupId)) back.add(shareOf(String.valueOf(s.ParentId), String.valueOf(s.UserOrGroupId)));
        }
        insert back;
        return done;
    }

    private static List<Kvell_Center__Share> chosenShares() {
        return [SELECT ParentId, UserOrGroupId FROM Kvell_Center__Share WHERE RowCause = 'Chosen__c'];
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
            if (wanted.get('redo') != null && found.get('redo') != null) {
                // Whose, compared below, and their records, as a load's are.
                Map<String, Object> wantedRedo = ((Map<String, Object>) wanted.get('redo')).clone();
                Map<String, Object> foundRedo = ((Map<String, Object>) found.get('redo')).clone();
                wanted.put('redo', wantedRedo.remove('jobs'));
                List<Object> foundJobs = listOf(foundRedo.remove('jobs'));
                for (Object one : foundJobs) Assert.isTrue(((Map<String, Object>) one).remove('mark') instanceof Integer, at + ': a job without its mark, which Salesforce alone gives');
                found.put('redo', foundJobs);
                Assert.areEqual(new Set<String>{ 'covers', 'dayChanges' }, foundRedo.keySet(), at + ': what working times out again needs');
                sameRecords(wantedRedo, foundRedo, name + ': the records of times to work out again');
            }
        }
        if (what == 'look') {
            Assert.isNotNull(found.remove('now'), at + ' says no time');
            wanted.remove('now');
            found.remove('me');
        }
        if ((what == 'findToErase' || what == 'jobsOf') && wanted.containsKey('now')) {
            Assert.isNotNull(found.remove('now'), at + ' says no time');
            wanted.remove('now');
        }
        if (what == 'whoCanOpen' && found.containsKey('people')) {
            found.put('people', madeHere(found.get('people')));
        }
        if (what == 'accessPage' && found.containsKey('people')) {
            found.put('people', madeHere(found.get('people')));
            if (wanted.containsKey('record')) onlySalesforces((Map<String, Object>) found.remove('salesforce'), listOf(wanted.get('record')).size(), at); // a super admin's; anyone else is given no such field
        }
        if (wanted.containsKey('entryId')) {
            wanted.remove('entryId');
            String made = (String) found.remove('entryId');
            Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Change__c WHERE Id = :made], at + ' names no history entry');
        }
        same(wanted, found, at);
    }

    /** Those of these people the table can name: an org has admins of its own. An id that is no account's is the table's. */
    private static List<Object> madeHere(Object somePeople) {
        List<Object> found = new List<Object>();
        for (Object one : listOf(somePeople)) {
            String id = (String) ((Map<String, Object>) one).get('id');
            if (KvellAccessNow.idIn(id) == null || ids.values().contains(id)) found.add(one);
        }
        return found;
    }

    /** What the page says that no other keeper does: its fields, and that every entry was given. KvellPeopleTest proves the rest. */
    private static void onlySalesforces(Map<String, Object> said, Integer entries, String at) {
        Assert.isNotNull(said, at + ' has no field of Salesforce\'s own');
        Assert.areEqual(new Set<String>{ 'entries', 'from', 'seesAll', 'seenPast', 'left', 'sharesAt', 'moveLeft' }, said.keySet(), at + ': its field of Salesforce\'s own');
        Assert.areEqual(entries, said.get('entries'), at + ': how many entries');
        if (entries == 0) Assert.isNull(said.get('from'), at + ': no entry, so no place');
        else Assert.areEqual(0, said.get('from'), at + ': from the first');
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
            [SELECT Body_1__c, Body_2__c FROM Kvell_Access__c], [SELECT Id, Body__c FROM Kvell_Access_Entry__c ORDER BY Id],
            [SELECT Id, Name, OwnerId, Only_People_Chosen__c FROM Kvell_Center__c ORDER BY Id], [SELECT Id, UserOrGroupId FROM Kvell_Center__Share ORDER BY Id],
            [SELECT Id, Name FROM Kvell_Room__c ORDER BY Id], [SELECT Id, Name, Role__c, Employee_Number__c, Erased__c FROM Kvell_Teacher__c ORDER BY Id],
            [SELECT Id FROM Kvell_Change__c ORDER BY Id], [SELECT Last__c FROM Kvell_Id_Series__c],
            [SELECT Id, Person__c, Job__c, By__c, At__c, Number__c, Before__c, Taken__c, Length__c, Stretches__c, Version__c, Redo__c, Marks__c, Told__c FROM Kvell_Person_Job__c ORDER BY Id]
        });
    }

    /** What is kept of teachers and who is joined, as the table writes it: every job joined, every ID number, a line for each department's history, and the last number made. */
    private static void sameKept(Map<String, Object> want, String at) {
        List<Object> joined = new List<Object>();
        for (Kvell_Person_Job__c one : [SELECT Person__c, Job__c, By__c, At__c, Number__c, Before__c, Taken__c, Redo__c, Told__c FROM Kvell_Person_Job__c ORDER BY At__c, Id]) {
            Map<String, Object> held = new Map<String, Object>{ 'Person' => one.Person__c, 'Job' => one.Job__c, 'By' => one.By__c, 'At' => one.At__c };
            if (one.Number__c != null) held.put('Number', one.Number__c);
            if (one.Before__c != null) held.put('Before', JSON.deserializeUntyped(one.Before__c));
            if (one.Taken__c != null) held.put('Taken', JSON.deserializeUntyped(one.Taken__c));
            if (one.Redo__c != null) held.put('Redo', one.Redo__c);
            if (one.Told__c != null) held.put('Told', one.Told__c);
            joined.add(held);
        }
        same(want.get('joined'), joined, at + ': who is joined');
        Map<String, Object> numbers = mapOf(want.get('numbers'));
        Map<Id, Kvell_Teacher__c> teachers = new Map<Id, Kvell_Teacher__c>([SELECT Id, Employee_Number__c FROM Kvell_Teacher__c]);
        Assert.areEqual(numbers.size(), teachers.size(), at + ': how many teachers');
        for (String one : numbers.keySet()) Assert.areEqual((String) numbers.get(one), teachers.get((Id) ids.get(one)).Employee_Number__c, at + ': the ID number of ' + one);
        List<String> wanted = new List<String>();
        for (Object raw : listOf(want.get('history'))) {
            Map<String, Object> line = (Map<String, Object>) translated(raw);
            wanted.add(line.get('location') + ' ' + line.get('byId') + ' ' + line.get('label'));
        }
        List<String> found = new List<String>();
        for (Kvell_Change__c line : [SELECT Center__c, CreatedById, Label__c FROM Kvell_Change__c]) found.add(line.Center__c + ' ' + line.CreatedById + ' ' + line.Label__c);
        wanted.sort();
        found.sort();
        Assert.areEqual(wanted, found, at + ': each history');
        Assert.areEqual(Integer.valueOf(want.get('idLast')), [SELECT Last__c FROM Kvell_Id_Series__c].Last__c.intValue(), at + ': the last ID number made');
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
        makePeople(base, (String) mapOf(c.get('call')).get('by'), CLEARED_AWAY.get((String) c.get('base')));
        makeRecords(base);
        moveOver(state);
        makeJoined(state);
        makeHistory(state, mapOf(c.get('call')).get('do') == 'erase');

        undoesTheOther = UNDOES_THE_OTHER.contains(index);
        String readThen = READ_BETWEEN.contains(index) ? KvellTestAccess.between() : null;
        Integer nextMade = 1;
        Integer startsAt = STARTS_LATER.contains(index) ? 2 : 0;
        Integer called = 0;
        for (Object raw : listOf(c.get('earlier'))) {
            if (called++ == startsAt) Test.startTest(); // the calls' own count of queries
            Map<String, Object> done = earlierAnswerTo((Map<String, Object>) raw);
            Assert.areEqual(!REFUSED_BEFORE.contains(index), done.get('ok'), name + ': an earlier call: ' + done);
            if (done.containsKey('entryId')) lastEntry = (String) done.get('entryId');
            else if (((Map<String, Object>) raw).get('do') == 'changePerson' && lastEntry == null) lastEntry = String.valueOf([SELECT Id FROM Kvell_Change__c ORDER BY CreatedDate DESC, Id DESC LIMIT 1].Id);
            for (Object made : mapOf(done.get('ids')).values()) {
                // The table numbers each record made and then its history entry, so the next one here is two on.
                ids.put('new-' + nextMade, (String) made);
                nextMade += 2;
            }
        }
        if (called <= startsAt) Test.startTest();
        if (TOLD_SINCE.contains(index)) tellLater(name);
        if (TOLD_NOBODY.contains(index)) Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Person_Job__c WHERE Told__c != null], name + ': an earlier call told someone');
        String before = c.get('unchanged') == true ? everything() : null;
        Map<String, Object> call = (Map<String, Object>) c.get('call');
        readBefore = READ_BEFORE.contains(index);
        readAt = readThen;
        Map<String, Object> answer = answerTo(call);
        Test.stopTest();

        sameAnswer((Map<String, Object>) c.get('answer'), answer, (String) call.get('do'), name);
        if (c.get('access') != null) same(c.get('access'), accessKept(), name + ': access');
        if (c.get('keeps') != null) sameKept((Map<String, Object>) c.get('keeps'), name);
        if (before != null) Assert.areEqual(before, everything(), name + ': something was changed');
        // Whatever was saved, the copy is saved too: the same records, at the newest entry.
        if (state.get('access') instanceof Map<String, Object>) {
            KvellTestAccess.assertCopied([SELECT COUNT() FROM Kvell_Access_Entry__c] > listOf(mapOf(state.get('access')).get('record')).size(), name);
        }
    }

    /** What the earlier calls told, as if they had told it two minutes from now: after the records here were made, by Salesforce's own clock. */
    private static void tellLater(String name) {
        List<Kvell_Person_Job__c> told = [SELECT Id FROM Kvell_Person_Job__c WHERE Told__c != null];
        Assert.isFalse(told.isEmpty(), name + ': the earlier calls told nobody anything');
        String later = Datetime.now().addMinutes(2).formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'');
        for (Kvell_Person_Job__c row : told) row.Told__c = later;
        KvellTestAccess.past('update', told);
    }

    @IsTest
    static void everyCaseInTheTableIsPlayedHereOrListed() {
        Assert.areEqual(465, ((List<Object>) table().get('cases')).size(), 'KvellAccessDoorCases has a case that is neither played nor listed here: add its method, or list it with why');
        Set<Integer> listed = new Set<Integer>();
        for (List<Integer> some : NOT_PLAYED.values()) listed.addAll(some);
        Assert.areEqual(18, listed.size(), 'the 447 others have a method each');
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
    static void case020() {
        play(20);
    }

    @IsTest
    static void case021() {
        play(21);
    }

    @IsTest
    static void case022() {
        play(22);
    }

    @IsTest
    static void case023() {
        play(23);
    }

    @IsTest
    static void case024() {
        play(24);
    }

    @IsTest
    static void case025() {
        play(25);
    }

    @IsTest
    static void case026() {
        play(26);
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
    static void case055() {
        play(55);
    }

    @IsTest
    static void case056() {
        play(56);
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
    static void case062() {
        play(62);
    }

    @IsTest
    static void case063() {
        play(63);
    }

    @IsTest
    static void case064() {
        play(64);
    }

    @IsTest
    static void case065() {
        play(65);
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

    @IsTest
    static void case127() {
        play(127);
    }

    @IsTest
    static void case128() {
        play(128);
    }

    @IsTest
    static void case129() {
        play(129);
    }

    @IsTest
    static void case130() {
        play(130);
    }

    @IsTest
    static void case131() {
        play(131);
    }

    @IsTest
    static void case132() {
        play(132);
    }

    @IsTest
    static void case133() {
        play(133);
    }

    @IsTest
    static void case134() {
        play(134);
    }

    @IsTest
    static void case135() {
        play(135);
    }

    @IsTest
    static void case136() {
        play(136);
    }

    @IsTest
    static void case137() {
        play(137);
    }

    @IsTest
    static void case138() {
        play(138);
    }

    @IsTest
    static void case139() {
        play(139);
    }

    @IsTest
    static void case140() {
        play(140);
    }

    @IsTest
    static void case141() {
        play(141);
    }

    @IsTest
    static void case142() {
        play(142);
    }

    @IsTest
    static void case143() {
        play(143);
    }

    @IsTest
    static void case144() {
        play(144);
    }

    @IsTest
    static void case145() {
        play(145);
    }

    @IsTest
    static void case146() {
        play(146);
    }

    @IsTest
    static void case147() {
        play(147);
    }

    @IsTest
    static void case148() {
        play(148);
    }

    @IsTest
    static void case149() {
        play(149);
    }

    @IsTest
    static void case150() {
        play(150);
    }

    @IsTest
    static void case151() {
        play(151);
    }

    @IsTest
    static void case152() {
        play(152);
    }

    @IsTest
    static void case153() {
        play(153);
    }

    @IsTest
    static void case154() {
        play(154);
    }

    @IsTest
    static void case155() {
        play(155);
    }

    @IsTest
    static void case156() {
        play(156);
    }

    @IsTest
    static void case157() {
        play(157);
    }

    @IsTest
    static void case158() {
        play(158);
    }

    @IsTest
    static void case159() {
        play(159);
    }

    @IsTest
    static void case160() {
        play(160);
    }

    @IsTest
    static void case161() {
        play(161);
    }

    @IsTest
    static void case162() {
        play(162);
    }

    @IsTest
    static void case163() {
        play(163);
    }

    @IsTest
    static void case164() {
        play(164);
    }

    @IsTest
    static void case165() {
        play(165);
    }

    @IsTest
    static void case166() {
        play(166);
    }

    @IsTest
    static void case167() {
        play(167);
    }

    @IsTest
    static void case168() {
        play(168);
    }

    @IsTest
    static void case169() {
        play(169);
    }

    @IsTest
    static void case170() {
        play(170);
    }

    @IsTest
    static void case171() {
        play(171);
    }

    @IsTest
    static void case172() {
        play(172);
    }

    @IsTest
    static void case173() {
        play(173);
    }

    @IsTest
    static void case174() {
        play(174);
    }

    @IsTest
    static void case175() {
        play(175);
    }

    @IsTest
    static void case176() {
        play(176);
    }

    @IsTest
    static void case177() {
        play(177);
    }

    @IsTest
    static void case178() {
        play(178);
    }

    @IsTest
    static void case179() {
        play(179);
    }

    @IsTest
    static void case180() {
        play(180);
    }

    @IsTest
    static void case181() {
        play(181);
    }

    @IsTest
    static void case182() {
        play(182);
    }

    @IsTest
    static void case183() {
        play(183);
    }

    @IsTest
    static void case184() {
        play(184);
    }

    @IsTest
    static void case185() {
        play(185);
    }

    @IsTest
    static void case186() {
        play(186);
    }

    @IsTest
    static void case187() {
        play(187);
    }

    @IsTest
    static void case189() {
        play(189);
    }

    @IsTest
    static void case190() {
        play(190);
    }

    @IsTest
    static void case191() {
        play(191);
    }

    @IsTest
    static void case192() {
        play(192);
    }

    @IsTest
    static void case193() {
        play(193);
    }

    @IsTest
    static void case194() {
        play(194);
    }

    @IsTest
    static void case195() {
        play(195);
    }

    @IsTest
    static void case196() {
        play(196);
    }

    @IsTest
    static void case197() {
        play(197);
    }

    @IsTest
    static void case198() {
        play(198);
    }

    @IsTest
    static void case199() {
        play(199);
    }

    @IsTest
    static void case200() {
        play(200);
    }

    @IsTest
    static void case201() {
        play(201);
    }

    @IsTest
    static void case202() {
        play(202);
    }

    @IsTest
    static void case203() {
        play(203);
    }

    @IsTest
    static void case204() {
        play(204);
    }

    @IsTest
    static void case205() {
        play(205);
    }

    @IsTest
    static void case206() {
        play(206);
    }

    @IsTest
    static void case207() {
        play(207);
    }

    @IsTest
    static void case208() {
        play(208);
    }

    @IsTest
    static void case209() {
        play(209);
    }

    @IsTest
    static void case210() {
        play(210);
    }

    @IsTest
    static void case211() {
        play(211);
    }

    @IsTest
    static void case212() {
        play(212);
    }

    @IsTest
    static void case213() {
        play(213);
    }

    @IsTest
    static void case214() {
        play(214);
    }

    @IsTest
    static void case215() {
        play(215);
    }

    @IsTest
    static void case216() {
        play(216);
    }

    @IsTest
    static void case217() {
        play(217);
    }

    @IsTest
    static void case218() {
        play(218);
    }

    @IsTest
    static void case219() {
        play(219);
    }

    @IsTest
    static void case220() {
        play(220);
    }

    @IsTest
    static void case221() {
        play(221);
    }

    @IsTest
    static void case222() {
        play(222);
    }

    @IsTest
    static void case223() {
        play(223);
    }

    @IsTest
    static void case224() {
        play(224);
    }

    @IsTest
    static void case225() {
        play(225);
    }

    @IsTest
    static void case226() {
        play(226);
    }

    @IsTest
    static void case227() {
        play(227);
    }

    @IsTest
    static void case228() {
        play(228);
    }

    @IsTest
    static void case229() {
        play(229);
    }

    @IsTest
    static void case230() {
        play(230);
    }

    @IsTest
    static void case231() {
        play(231);
    }

    @IsTest
    static void case232() {
        play(232);
    }

    @IsTest
    static void case233() {
        play(233);
    }

    @IsTest
    static void case234() {
        play(234);
    }

    @IsTest
    static void case235() {
        play(235);
    }

    @IsTest
    static void case236() {
        play(236);
    }

    @IsTest
    static void case237() {
        play(237);
    }

    @IsTest
    static void case238() {
        play(238);
    }

    @IsTest
    static void case239() {
        play(239);
    }

    @IsTest
    static void case240() {
        play(240);
    }

    @IsTest
    static void case241() {
        play(241);
    }

    @IsTest
    static void case242() {
        play(242);
    }

    @IsTest
    static void case243() {
        play(243);
    }

    @IsTest
    static void case244() {
        play(244);
    }

    @IsTest
    static void case245() {
        play(245);
    }

    @IsTest
    static void case246() {
        play(246);
    }

    @IsTest
    static void case247() {
        play(247);
    }

    @IsTest
    static void case248() {
        play(248);
    }

    @IsTest
    static void case249() {
        play(249);
    }

    @IsTest
    static void case250() {
        play(250);
    }

    @IsTest
    static void case251() {
        play(251);
    }

    @IsTest
    static void case252() {
        play(252);
    }

    @IsTest
    static void case253() {
        play(253);
    }

    @IsTest
    static void case254() {
        play(254);
    }

    @IsTest
    static void case255() {
        play(255);
    }

    @IsTest
    static void case256() {
        play(256);
    }

    @IsTest
    static void case257() {
        play(257);
    }

    @IsTest
    static void case258() {
        play(258);
    }

    @IsTest
    static void case259() {
        play(259);
    }

    @IsTest
    static void case260() {
        play(260);
    }

    @IsTest
    static void case261() {
        play(261);
    }

    @IsTest
    static void case262() {
        play(262);
    }

    @IsTest
    static void case263() {
        play(263);
    }

    @IsTest
    static void case264() {
        play(264);
    }

    @IsTest
    static void case265() {
        play(265);
    }

    @IsTest
    static void case266() {
        play(266);
    }

    @IsTest
    static void case267() {
        play(267);
    }

    @IsTest
    static void case268() {
        play(268);
    }

    @IsTest
    static void case269() {
        play(269);
    }

    @IsTest
    static void case270() {
        play(270);
    }

    @IsTest
    static void case271() {
        play(271);
    }

    @IsTest
    static void case272() {
        play(272);
    }

    @IsTest
    static void case273() {
        play(273);
    }

    @IsTest
    static void case274() {
        play(274);
    }

    @IsTest
    static void case275() {
        play(275);
    }

    @IsTest
    static void case276() {
        play(276);
    }

    @IsTest
    static void case277() {
        play(277);
    }

    @IsTest
    static void case278() {
        play(278);
    }

    @IsTest
    static void case279() {
        play(279);
    }

    @IsTest
    static void case280() {
        play(280);
    }

    @IsTest
    static void case281() {
        play(281);
    }

    @IsTest
    static void case282() {
        play(282);
    }

    @IsTest
    static void case283() {
        play(283);
    }

    @IsTest
    static void case284() {
        play(284);
    }

    @IsTest
    static void case285() {
        play(285);
    }

    @IsTest
    static void case286() {
        play(286);
    }

    @IsTest
    static void case287() {
        play(287);
    }

    @IsTest
    static void case288() {
        play(288);
    }

    @IsTest
    static void case289() {
        play(289);
    }

    @IsTest
    static void case290() {
        play(290);
    }

    @IsTest
    static void case291() {
        play(291);
    }

    @IsTest
    static void case298() {
        play(298);
    }

    @IsTest
    static void case299() {
        play(299);
    }

    @IsTest
    static void case300() {
        play(300);
    }

    @IsTest
    static void case301() {
        play(301);
    }

    @IsTest
    static void case302() {
        play(302);
    }

    @IsTest
    static void case303() {
        play(303);
    }

    @IsTest
    static void case304() {
        play(304);
    }

    @IsTest
    static void case305() {
        play(305);
    }

    @IsTest
    static void case306() {
        play(306);
    }

    @IsTest
    static void case307() {
        play(307);
    }

    @IsTest
    static void case308() {
        play(308);
    }

    @IsTest
    static void case309() {
        play(309);
    }

    @IsTest
    static void case310() {
        play(310);
    }

    @IsTest
    static void case311() {
        play(311);
    }

    @IsTest
    static void case312() {
        play(312);
    }

    @IsTest
    static void case313() {
        play(313);
    }

    @IsTest
    static void case314() {
        play(314);
    }

    @IsTest
    static void case315() {
        play(315);
    }

    @IsTest
    static void case316() {
        play(316);
    }

    @IsTest
    static void case317() {
        play(317);
    }

    @IsTest
    static void case318() {
        play(318);
    }

    @IsTest
    static void case319() {
        play(319);
    }

    @IsTest
    static void case320() {
        play(320);
    }

    @IsTest
    static void case321() {
        play(321);
    }

    @IsTest
    static void case322() {
        play(322);
    }

    @IsTest
    static void case323() {
        play(323);
    }

    @IsTest
    static void case324() {
        play(324);
    }

    @IsTest
    static void case325() {
        play(325);
    }

    @IsTest
    static void case326() {
        play(326);
    }

    @IsTest
    static void case327() {
        play(327);
    }

    @IsTest
    static void case328() {
        play(328);
    }

    @IsTest
    static void case329() {
        play(329);
    }

    @IsTest
    static void case330() {
        play(330);
    }

    @IsTest
    static void case331() {
        play(331);
    }

    @IsTest
    static void case332() {
        play(332);
    }

    @IsTest
    static void case333() {
        play(333);
    }

    @IsTest
    static void case334() {
        play(334);
    }

    @IsTest
    static void case335() {
        play(335);
    }

    @IsTest
    static void case336() {
        play(336);
    }

    @IsTest
    static void case337() {
        play(337);
    }

    @IsTest
    static void case338() {
        play(338);
    }

    @IsTest
    static void case339() {
        play(339);
    }

    @IsTest
    static void case340() {
        play(340);
    }

    @IsTest
    static void case341() {
        play(341);
    }

    @IsTest
    static void case342() {
        play(342);
    }

    @IsTest
    static void case343() {
        play(343);
    }

    @IsTest
    static void case344() {
        play(344);
    }

    @IsTest
    static void case345() {
        play(345);
    }

    @IsTest
    static void case346() {
        play(346);
    }

    @IsTest
    static void case347() {
        play(347);
    }

    @IsTest
    static void case348() {
        play(348);
    }

    @IsTest
    static void case349() {
        play(349);
    }

    @IsTest
    static void case350() {
        play(350);
    }

    @IsTest
    static void case352() {
        play(352);
    }

    @IsTest
    static void case353() {
        play(353);
    }

    @IsTest
    static void case354() {
        play(354);
    }

    @IsTest
    static void case355() {
        play(355);
    }

    @IsTest
    static void case356() {
        play(356);
    }

    @IsTest
    static void case357() {
        play(357);
    }

    @IsTest
    static void case358() {
        play(358);
    }

    @IsTest
    static void case359() {
        play(359);
    }

    @IsTest
    static void case360() {
        play(360);
    }

    @IsTest
    static void case361() {
        play(361);
    }

    @IsTest
    static void case362() {
        play(362);
    }

    @IsTest
    static void case363() {
        play(363);
    }

    @IsTest
    static void case364() {
        play(364);
    }

    @IsTest
    static void case365() {
        play(365);
    }

    @IsTest
    static void case366() {
        play(366);
    }

    @IsTest
    static void case367() {
        play(367);
    }

    @IsTest
    static void case368() {
        play(368);
    }

    @IsTest
    static void case369() {
        play(369);
    }

    @IsTest
    static void case370() {
        play(370);
    }

    @IsTest
    static void case371() {
        play(371);
    }

    @IsTest
    static void case372() {
        play(372);
    }

    @IsTest
    static void case373() {
        play(373);
    }

    @IsTest
    static void case374() {
        play(374);
    }

    @IsTest
    static void case375() {
        play(375);
    }

    @IsTest
    static void case376() {
        play(376);
    }

    @IsTest
    static void case377() {
        play(377);
    }

    @IsTest
    static void case378() {
        play(378);
    }

    @IsTest
    static void case379() {
        play(379);
    }

    @IsTest
    static void case380() {
        play(380);
    }

    @IsTest
    static void case381() {
        play(381);
    }

    @IsTest
    static void case382() {
        play(382);
    }

    @IsTest
    static void case383() {
        play(383);
    }

    @IsTest
    static void case384() {
        play(384);
    }

    @IsTest
    static void case385() {
        play(385);
    }

    @IsTest
    static void case386() {
        play(386);
    }

    @IsTest
    static void case387() {
        play(387);
    }

    @IsTest
    static void case388() {
        play(388);
    }

    @IsTest
    static void case389() {
        play(389);
    }

    @IsTest
    static void case390() {
        play(390);
    }

    @IsTest
    static void case391() {
        play(391);
    }

    @IsTest
    static void case392() {
        play(392);
    }

    @IsTest
    static void case393() {
        play(393);
    }

    @IsTest
    static void case394() {
        play(394);
    }

    @IsTest
    static void case395() {
        play(395);
    }

    @IsTest
    static void case396() {
        play(396);
    }

    @IsTest
    static void case397() {
        play(397);
    }

    @IsTest
    static void case398() {
        play(398);
    }

    @IsTest
    static void case399() {
        play(399);
    }

    @IsTest
    static void case400() {
        play(400);
    }

    @IsTest
    static void case401() {
        play(401);
    }

    @IsTest
    static void case402() {
        play(402);
    }

    @IsTest
    static void case403() {
        play(403);
    }

    @IsTest
    static void case404() {
        play(404);
    }

    @IsTest
    static void case405() {
        play(405);
    }

    @IsTest
    static void case406() {
        play(406);
    }

    @IsTest
    static void case407() {
        play(407);
    }

    @IsTest
    static void case408() {
        play(408);
    }

    @IsTest
    static void case410() {
        play(410);
    }

    @IsTest
    static void case413() {
        play(413);
    }

    @IsTest
    static void case414() {
        play(414);
    }

    @IsTest
    static void case415() {
        play(415);
    }

    @IsTest
    static void case416() {
        play(416);
    }

    @IsTest
    static void case417() {
        play(417);
    }

    @IsTest
    static void case418() {
        play(418);
    }

    @IsTest
    static void case419() {
        play(419);
    }

    @IsTest
    static void case420() {
        play(420);
    }

    @IsTest
    static void case421() {
        play(421);
    }

    @IsTest
    static void case422() {
        play(422);
    }

    @IsTest
    static void case423() {
        play(423);
    }

    @IsTest
    static void case424() {
        play(424);
    }

    @IsTest
    static void case426() {
        play(426);
    }

    @IsTest
    static void case427() {
        play(427);
    }

    @IsTest
    static void case428() {
        play(428);
    }

    @IsTest
    static void case429() {
        play(429);
    }

    @IsTest
    static void case430() {
        play(430);
    }

    @IsTest
    static void case431() {
        play(431);
    }

    @IsTest
    static void case432() {
        play(432);
    }

    @IsTest
    static void case433() {
        play(433);
    }

    @IsTest
    static void case434() {
        play(434);
    }

    @IsTest
    static void case435() {
        play(435);
    }

    @IsTest
    static void case436() {
        play(436);
    }

    @IsTest
    static void case437() {
        play(437);
    }

    @IsTest
    static void case438() {
        play(438);
    }

    @IsTest
    static void case439() {
        play(439);
    }

    @IsTest
    static void case440() {
        play(440);
    }

    @IsTest
    static void case441() {
        play(441);
    }

    @IsTest
    static void case442() {
        play(442);
    }

    @IsTest
    static void case443() {
        play(443);
    }

    @IsTest
    static void case444() {
        play(444);
    }

    @IsTest
    static void case445() {
        play(445);
    }

    @IsTest
    static void case446() {
        play(446);
    }

    @IsTest
    static void case447() {
        play(447);
    }

    @IsTest
    static void case448() {
        play(448);
    }

    @IsTest
    static void case449() {
        play(449);
    }

    @IsTest
    static void case450() {
        play(450);
    }

    @IsTest
    static void case451() {
        play(451);
    }

    @IsTest
    static void case452() {
        play(452);
    }

    @IsTest
    static void case453() {
        play(453);
    }

    @IsTest
    static void case454() {
        play(454);
    }

    @IsTest
    static void case455() {
        play(455);
    }

    @IsTest
    static void case456() {
        play(456);
    }

    @IsTest
    static void case457() {
        play(457);
    }

    @IsTest
    static void case458() {
        play(458);
    }

    @IsTest
    static void case459() {
        play(459);
    }

    @IsTest
    static void case460() {
        play(460);
    }

    @IsTest
    static void case461() {
        play(461);
    }

    @IsTest
    static void case462() {
        play(462);
    }

    @IsTest
    static void case463() {
        play(463);
    }

    @IsTest
    static void case464() {
        play(464);
    }
}
