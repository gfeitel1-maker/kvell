/**
 * What is kept of who may do what in a center moved over (KvellAccessStore, the triggers on Kvell_Access__c and
 * Kvell_Access_Entry__c; docs/engineering/access-salesforce.md, "What is kept"): that only the store changes it, that what
 * is saved is read back exactly, and that a center whose record is lost stays moved over and takes no change.
 *
 * A center is moved over by KvellTestAccess, the only way there is anywhere in Kvell yet. Every name is invented.
 */
@IsTest
private class KvellAccessStoreTest {
    private static final String AT = '2026-12-23T19:04:00.000Z';
    private static final Integer FIELD = 131072;
    private static final String EMOJI = '\uD83C\uDF31';

    // ---------- making and reading ----------

    private static void plainly(String operation, SObject row) {
        KvellTestAccess.plainly(operation, row);
    }

    private static void past(String operation, SObject row) {
        KvellTestAccess.past(operation, row);
    }

    /** Moves this test's center over, its access holding nothing yet. */
    private static Kvell_Access__c moveOver() {
        return KvellTestAccess.moveOver(new Map<String, Object>());
    }

    private static Map<String, Object> record(String text) {
        return (Map<String, Object>) JSON.deserializeUntyped(text);
    }

    private static Map<String, Object> entry(String who) {
        return new Map<String, Object>{ 'At' => AT, 'By' => who, 'What' => 'steppedDown' };
    }

    /** One change saved as a door saves it: these records, and one entry. */
    private static void change(Map<String, Object> center, Map<String, Object> entry) {
        Map<String, Object> after = center.clone();
        after.put('record', new List<Object>{ entry });
        KvellAccessStore.lock();
        KvellAccessStore.save(after);
    }

    private static List<String> pieces() {
        Kvell_Access__c row = [SELECT Body_1__c, Body_2__c, Body_3__c, Body_4__c FROM Kvell_Access__c];
        return new List<String>{ row.Body_1__c, row.Body_2__c, row.Body_3__c, row.Body_4__c };
    }

    /** All that is kept: the record's fields and the entries, in order. */
    private static String kept() {
        return JSON.serialize(new List<Object>{
            [SELECT Key__c, Body_1__c, Body_2__c, Body_3__c, Body_4__c FROM Kvell_Access__c],
            [SELECT Seq__c, Body__c, What__c, User__c, Alone__c FROM Kvell_Access_Entry__c ORDER BY Seq__c]
        });
    }

    /** A value written out with each record's fields by name, so two are compared exactly: a missing field isn't a null, and capitals count. */
    private static String written(Object value) {
        List<String> items = new List<String>();
        if (value instanceof List<Object>) {
            for (Object item : (List<Object>) value) items.add(written(item));
            return '[' + String.join(items, ',') + ']';
        }
        if (value instanceof Map<String, Object>) {
            Map<String, Object> fields = (Map<String, Object>) value;
            List<String> names = new List<String>(fields.keySet());
            names.sort();
            for (String name : names) items.add(JSON.serialize(name) + ':' + written(fields.get(name)));
            return '{' + String.join(items, ',') + '}';
        }
        return JSON.serialize(value);
    }

    /** Writes to the log how much of Salesforce's limits a heavy test has used. */
    private static void logUsed(String what) {
        String used = 'heap ' + Limits.getHeapSize() + ' of ' + Limits.getLimitHeapSize() + ', CPU ' + Limits.getCpuTime() + ' of ' + Limits.getLimitCpuTime();
        System.debug(LoggingLevel.INFO, what + ': ' + used);
    }

    private static User person(String name, String profileName, List<String> sets) {
        User u;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            Profile p = [SELECT Id FROM Profile WHERE Name = :profileName LIMIT 1];
            u = new User(
                Alias = name.left(8).toLowerCase(), Email = 'kvell.' + name.toLowerCase() + '@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = name,
                LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', ProfileId = p.Id, TimeZoneSidKey = 'America/New_York',
                Username = 'kvell.store.' + Crypto.getRandomInteger() + '@example.invalid'
            );
            insert u;
            for (PermissionSet s : [SELECT Id FROM PermissionSet WHERE Name IN :sets]) insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = s.Id);
        }
        return u;
    }

    private static void assertRefused(String operation, SObject row, String what) {
        try {
            plainly(operation, row);
            Assert.fail(what + ': the ' + operation + ' went through');
        } catch (DmlException e) {
            Assert.isTrue(e.getMessage().contains(KvellAccessStore.NOT_BY_HAND), what + ', ' + operation + ': ' + e.getMessage());
        }
    }

    /** Saving these records is refused, and nothing kept has changed. */
    private static void assertNotSaved(Map<String, Object> center, String what) {
        String before = kept();
        try {
            KvellAccessStore.save(center);
            Assert.fail(what + ': saved');
        } catch (KvellAccessStore.UnreadableException e) {
            Assert.areEqual(before, kept(), what);
        }
    }

    private static void assertNoLock(String what) {
        try {
            KvellAccessStore.lock();
            Assert.fail(what + ': locked');
        } catch (KvellAccessStore.UnreadableException e) {
            Assert.isNotNull(e, what);
        }
    }

    // ---------- the only admin there is ----------

    // The account Kvell's mail runs as is nobody new; anyone else who could sign in brings People and access back.
    @IsTest
    static void theMailAccountIsNobodyNew() {
        User dana;
        User mail;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            dana = KvellTestAccess.person('Dana', new List<String>{ 'Kvell_Admin' }, null);
            mail = KvellTestAccess.person('Morgan', new List<String>{ 'Kvell_Admin' }, null);
        }
        Kvell_Center__c maple = new Kvell_Center__c(Name = 'Maple Room', Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0), Open_Weekdays__c = 'Monday', Time_Zone__c = 'America/New_York');
        insert maple;
        Set<String> strangers = KvellAccessNow.known(); // the org's own admins, whom the move left out
        strangers.removeAll(new Set<String>{ (String) dana.Id, (String) mail.Id });
        Map<String, Object> center = KvellTestAccess.center(
            new List<Object>{ KvellTestAccess.part('whole', null), KvellTestAccess.part((String) maple.Id, 'whole') },
            new List<Object>{ KvellTestAccess.user(dana.Id, true) }, new List<Object>{ KvellTestAccess.position('whole', dana.Id, '2026-01-01', null) }, new List<Object>()
        );
        center.put('leftOut', new List<String>(strangers));
        KvellTestAccess.moveOver(center);
        System.runAs(dana) {
            Assert.areEqual('all', KvellAccessStore.peopleAndAccess(), 'someone new could sign in');
            KvellMoveFacts.mailInTest = mail.Id;
            Assert.areEqual('one', KvellAccessStore.peopleAndAccess(), 'they are only the account Kvell\'s mail runs as');
        }
    }

    // Someone removed whose Kvell Admin Salesforce still gives keeps People and access there, which is where that is said; their account being on doesn't.
    @IsTest
    static void whatARemovalLeftIsSomethingWaiting() {
        User dana;
        User sam;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            dana = KvellTestAccess.person('Dana', new List<String>{ 'Kvell_Admin' }, null);
            sam = KvellTestAccess.person('Sam', new List<String>{ 'Kvell_Admin' }, null);
        }
        Kvell_Center__c maple = new Kvell_Center__c(Name = 'Maple Room', Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0), Open_Weekdays__c = 'Monday', Time_Zone__c = 'America/New_York');
        insert maple;
        Set<String> strangers = KvellAccessNow.known(); // the org's own admins, whom the move left out
        strangers.removeAll(new Set<String>{ (String) dana.Id, (String) sam.Id });
        Map<String, Object> removed = KvellTestAccess.user(sam.Id, false);
        removed.put('Removed', true);
        Map<String, Object> center = KvellTestAccess.center(
            new List<Object>{ KvellTestAccess.part('whole', null), KvellTestAccess.part((String) maple.Id, 'whole') },
            new List<Object>{ KvellTestAccess.user(dana.Id, true), removed }, new List<Object>{ KvellTestAccess.position('whole', dana.Id, '2026-01-01', null) }, new List<Object>()
        );
        center.put('leftOut', new List<String>(strangers));
        KvellTestAccess.moveOver(center);
        System.runAs(dana) {
            Assert.areEqual('all', KvellAccessStore.peopleAndAccess(), 'Salesforce still gives Sam Kvell Admin');
        }
        System.runAs(new User(Id = UserInfo.getUserId())) {
            delete [SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :sam.Id AND PermissionSet.Name = 'Kvell_Admin'];
        }
        System.runAs(dana) {
            Assert.areEqual('one', KvellAccessStore.peopleAndAccess(), 'only Sam\'s account is still on');
        }
    }

    // ---------- moved over or not ----------

    // A center not moved over is told so for two small queries, once, and nothing the store does moves it over.
    @IsTest
    static void aCenterNotMovedOverStaysSo() {
        Integer before = Limits.getQueries();
        Assert.isFalse(KvellAccessStore.movedOver(), 'nothing says it is moved over');
        Assert.areEqual(2, Limits.getQueries() - before, 'two queries');
        Assert.isFalse(KvellAccessStore.movedOver(), 'asked again');
        Assert.areEqual(2, Limits.getQueries() - before, 'and none after that');
        Assert.isNull(KvellAccessStore.read(), 'there is nothing to read');
        assertNoLock('there is nothing to lock');
        assertNotSaved(new Map<String, Object>{ 'record' => new List<Object>{ entry('u1') } }, 'with nothing to save in');
        KvellAccessStore.moved = null;
        Assert.isFalse(KvellAccessStore.movedOver(), 'and still isn\'t moved over');
    }

    // The record moves it over, one query to say so.
    @IsTest
    static void aCenterWithItsRecordIsMovedOver() {
        moveOver();
        Integer before = Limits.getQueries();
        Assert.isTrue(KvellAccessStore.movedOver(), 'its record is there');
        Assert.areEqual(1, Limits.getQueries() - before, 'one query');
    }

    // The record lost, however that came about: still moved over, every answer a no, and every change refused.
    @IsTest
    static void aCenterWhoseRecordIsGoneOpensNothingAndTakesNoChange() {
        Kvell_Access__c row = moveOver();
        Map<String, Object> center = record('{ "parts": [{ "Id": "c" }], "users": [{ "Id": "u1", "Person": "dana", "Super": true }] }');
        change(center, entry('u1'));
        Assert.areEqual('yes', KvellMay.may(KvellAccessStore.read(), 'u1', new Map<String, Object>{ 'do' => 'runAccess' }, '2026-12-23'), 'while it is there');
        past('delete', row);
        Assert.isTrue(KvellAccessStore.movedOver(), 'its entry says so');
        Assert.isNull(KvellAccessStore.read(), 'nothing can be read');
        Assert.areEqual('no', KvellMay.may(KvellAccessStore.read(), 'u1', new Map<String, Object>{ 'do' => 'runAccess' }, '2026-12-23'), 'a super admin gets no');
        assertNoLock('there is no record to lock');
        center.put('record', new List<Object>{ entry('u1') });
        assertNotSaved(center, 'the record is gone');
        // And nobody puts it back by hand, from the recycle bin or anew.
        assertRefused('undelete', row, 'the lost record');
        assertRefused('insert', new Kvell_Access__c(Key__c = 'center', Body_1__c = '{}'), 'a new record');
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Access_Entry__c], 'the entry stays');
    }

    // Text that is empty, isn't JSON or isn't an object: moved over, nothing to read, and no change, so it is never written over.
    @IsTest
    static void recordsThatCanNotBeReadOpenNothingAndStayAsTheyAre() {
        Kvell_Access__c row = moveOver();
        for (String text : new List<String>{ null, 'null', '"Maple"', '[]', '7', 'true', '{', '{"parts":[}', 'Maple' }) {
            row.Body_1__c = text;
            past('update', row);
            String what = 'text ' + text;
            Assert.isTrue(KvellAccessStore.movedOver(), what);
            Assert.isNull(KvellAccessStore.read(), what);
            assertNoLock(what);
            assertNotSaved(new Map<String, Object>{ 'record' => new List<Object>{ entry('u1') } }, what);
        }
    }

    // ---------- who may change it ----------

    /** Every ordinary save of either object is refused to whoever is signed in; the entry given is there, the record too. */
    private static void assertNothingByHand(Kvell_Access__c row, Kvell_Access_Entry__c entry, String what) {
        assertRefused('update', new Kvell_Access__c(Id = row.Id, Body_1__c = '{"users":[]}'), what);
        assertRefused('update', new Kvell_Access__c(Id = row.Id, Seen_Past__c = '{}'), what);
        assertRefused('delete', row, what);
        assertRefused('insert', new Kvell_Access__c(Key__c = 'center'), what);
        assertRefused('insert', new Kvell_Access_Entry__c(Seq__c = 7, Body__c = '{}'), what);
        assertRefused('update', new Kvell_Access_Entry__c(Id = entry.Id, Body__c = '{}'), what);
        assertRefused('update', new Kvell_Access_Entry__c(Id = entry.Id, Alone__c = true), what);
        assertRefused('delete', entry, what);
    }

    // A plain edit is refused whoever makes it, a system administrator too. These saves are in system mode, where no
    // missing permission can be what refuses them.
    @IsTest
    static void nobodyChangesItByHand() {
        User admin = person('Morgan', 'System Administrator', new List<String>());
        Kvell_Access__c row = moveOver();
        change(new Map<String, Object>(), entry('u1'));
        Kvell_Access_Entry__c entry = [SELECT Id FROM Kvell_Access_Entry__c];
        String before = kept();
        assertNothingByHand(row, entry, 'whoever runs the tests');
        System.runAs(admin) {
            Assert.isTrue([SELECT PermissionsModifyAllData FROM Profile WHERE Id = :UserInfo.getProfileId()].PermissionsModifyAllData, 'they may change all data');
            assertNothingByHand(row, entry, 'a system administrator');
        }
        Assert.areEqual(before, kept(), 'nothing has changed');
        past('delete', entry);
        past('delete', row);
        System.runAs(admin) {
            assertRefused('undelete', entry, 'a system administrator');
            assertRefused('undelete', row, 'a system administrator');
        }
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Access__c], 'the record stays deleted');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Access_Entry__c], 'and the entry');
    }

    // Even while the store saves, an entry is only ever added, and the record is never made, deleted or restored.
    @IsTest
    static void theStoreItselfOnlyEverAddsAnEntry() {
        Kvell_Access__c row = moveOver();
        change(new Map<String, Object>(), entry('u1'));
        Kvell_Access_Entry__c entry = [SELECT Id FROM Kvell_Access_Entry__c];
        KvellAccessStore.saving = true;
        assertRefused('update', new Kvell_Access_Entry__c(Id = entry.Id, Body__c = '{}'), 'while saving');
        assertRefused('delete', entry, 'while saving');
        assertRefused('insert', new Kvell_Access__c(Key__c = 'center'), 'while saving');
        assertRefused('delete', row, 'while saving');
        past('delete', entry);
        past('delete', row);
        assertRefused('undelete', entry, 'while saving');
        assertRefused('undelete', row, 'while saving');
    }

    // One record for the whole center, even past the triggers: the same key is refused, and so is any other.
    @IsTest
    static void aSecondRecordIsRefused() {
        moveOver();
        for (String key : new List<String>{ 'center', 'Center', 'another' }) {
            try {
                past('insert', new Kvell_Access__c(Key__c = key, Body_1__c = '{}'));
                Assert.fail('a second record, ' + key);
            } catch (DmlException e) {
                Assert.isFalse(e.getMessage().contains(KvellAccessStore.NOT_BY_HAND), 'the triggers let it by: ' + e.getMessage());
            }
        }
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Access__c], 'one record');
    }

    // A Kvell Admin, an all-locations one too, finds neither object. The store reads and saves for them all the same.
    @IsTest
    static void aKvellAdminFindsNeitherObject() {
        User dana = person('Dana', 'Standard User', new List<String>{ 'Kvell_Admin', 'Kvell_Overseer' });
        moveOver();
        change(new Map<String, Object>(), entry('u1'));
        System.runAs(dana) {
            Assert.areEqual(2, [SELECT COUNT() FROM PermissionSetAssignment WHERE AssigneeId = :dana.Id AND PermissionSet.IsOwnedByProfile = false], 'they hold both sets');
            for (SObjectType kind : new List<SObjectType>{ Kvell_Access__c.SObjectType, Kvell_Access_Entry__c.SObjectType }) {
                Schema.DescribeSObjectResult described = kind.getDescribe();
                Assert.isFalse(described.isAccessible() || described.isCreateable() || described.isUpdateable() || described.isDeletable(), described.getName() + ' may be opened');
                try {
                    Integer found = Database.countQuery('SELECT COUNT() FROM ' + described.getName(), AccessLevel.USER_MODE);
                    Assert.fail(described.getName() + ' was found: ' + found);
                } catch (QueryException e) {
                    Assert.isTrue(KvellAnswers.isAccess(e), e.getMessage());
                }
            }
            Assert.isTrue(KvellAccessStore.movedOver(), 'the store tells them');
            change(new Map<String, Object>{ 'zone' => 'America/New_York' }, entry('u2'));
            Assert.areEqual('America/New_York', KvellAccessStore.read().get('zone'), 'what they saved is read');
        }
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Access_Entry__c], 'their entry is there');
    }

    // ---------- the lock and the save ----------

    // Someone else holding the lock is told apart from records that can't be read.
    @IsTest
    static void aLockSomeoneElseHoldsIsBusy() {
        moveOver();
        KvellAccessStore.busyInTest = true;
        try {
            KvellAccessStore.lock();
            Assert.fail('locked');
        } catch (KvellAccessStore.BusyException e) {
            assertNotSaved(new Map<String, Object>{ 'record' => new List<Object>{ entry('u1') } }, 'without the lock');
        }
    }

    // One lock, one save: what was read before another save is never written over it.
    @IsTest
    static void eachSaveNeedsALockOfItsOwn() {
        moveOver();
        Map<String, Object> center = new Map<String, Object>{ 'zone' => 'America/New_York', 'record' => new List<Object>{ entry('u1') } };
        assertNotSaved(center, 'never locked');
        KvellAccessStore.read();
        assertNotSaved(center, 'only read');
        KvellAccessStore.lock();
        KvellAccessStore.save(center);
        assertNotSaved(center, 'the lock was for the save before');
        KvellAccessStore.lock();
        KvellAccessStore.save(center);
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Access_Entry__c], 'two saves, two entries');
    }

    // A rollback lets the lock go without the store being told. Someone else's change saved after that is never written over.
    @IsTest
    static void aLockLetGoWritesOverNobody() {
        moveOver();
        change(new Map<String, Object>{ 'zone' => 'America/New_York' }, entry('u1'));
        Savepoint beforeTheLock = Database.setSavepoint();
        Map<String, Object> center = KvellAccessStore.lock();
        Database.rollback(beforeTheLock);
        past('insert', new Kvell_Access_Entry__c(Seq__c = 1, Body__c = '{}')); // the other change's entry
        String before = kept();
        center.put('zone', 'America/Chicago');
        center.put('record', new List<Object>{ entry('u2') });
        try {
            KvellAccessStore.save(center);
            Assert.fail('saved over the other change');
        } catch (DmlException e) {
            Assert.areEqual(StatusCode.DUPLICATE_VALUE, e.getDmlType(0), e.getMessage());
        }
        Assert.areEqual(before, kept(), 'nothing has changed');
        change(new Map<String, Object>{ 'zone' => 'America/Chicago' }, entry('u2'));
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Access_Entry__c], 'locked again, it is saved');
    }

    // A change without exactly one entry isn't one.
    @IsTest
    static void aChangeHasOneEntry() {
        moveOver();
        for (Object made : new List<Object>{ null, 'x', new Map<String, Object>(), new List<Object>(), new List<Object>{ entry('u1'), entry('u2') }, new List<Object>{ 7 }, new List<Object>{ null } }) {
            KvellAccessStore.lock();
            assertNotSaved(new Map<String, Object>{ 'record' => made }, 'record ' + JSON.serialize(made));
        }
        KvellAccessStore.lock();
        assertNotSaved(new Map<String, Object>(), 'no record at all');
        KvellAccessStore.lock();
        assertNotSaved(null, 'nothing');
    }

    // Entries keep the order they were made in, past nine too, each exactly as made, and never kept with the records.
    @IsTest
    static void entriesKeepTheirOrder() {
        moveOver();
        List<String> made = new List<String>();
        for (Integer i = 0; i < 12; i++) {
            Map<String, Object> one = entry('u' + i);
            one.put('Title', ' Lead ' + EMOJI + '\n"' + i + '" ');
            one.put('To', null);
            made.add(JSON.serialize(one));
            change(new Map<String, Object>{ 'zone' => 'America/New_York' }, one);
        }
        List<Kvell_Access_Entry__c> entries = [SELECT Seq__c, Body__c FROM Kvell_Access_Entry__c ORDER BY Seq__c];
        Assert.areEqual(12, entries.size(), 'one a change');
        for (Integer i = 0; i < 12; i++) {
            Assert.areEqual(i, entries[i].Seq__c.intValue(), 'its place');
            Assert.isTrue(made[i].equals(entries[i].Body__c), entries[i].Body__c + ', not ' + made[i]);
        }
        Assert.isFalse(String.join(pieces(), '').contains('steppedDown'), 'no entry is in the records');
        Assert.areEqual('[]', JSON.serialize(KvellAccessStore.read().get('record')), 'nor read with them');
    }

    // The one way a center is moved over: the records and first entries read back as given, once, and nothing kept when anything is wrong.
    @IsTest
    static void oneWayInMakesTheRecord() {
        Map<String, Object> center = record('{"zone":"America/New_York","parts":[{"Id":"p1","Name":"  Center  ","Under":null}],"users":[]}');
        List<Object> first = new List<Object>{ record('{"What":"moved","At":"2026-12-01T15:00:00.000Z"}'), record('{"What":"named","User":"u1"}') };
        // Whoever calls it: only inside the switch.
        try {
            KvellAccessStore.moveOver(center, first);
            Assert.fail('moved over past the switch');
        } catch (KvellAccessStore.UnreadableException e) {
            Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Access__c], 'nothing is made');
        }
        KvellMove.switching = true;
        for (List<Object> bad : new List<List<Object>>{ new List<Object>(), null }) {
            try {
                if (bad == null) KvellAccessStore.moveOver(null, first);
                else KvellAccessStore.moveOver(center, bad);
                Assert.fail('nothing to begin with');
            } catch (KvellAccessStore.UnreadableException e) {
                Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Access__c], 'nothing is made');
            }
        }
        KvellAccessStore.moveOver(center, first);
        Assert.isTrue(KvellAccessStore.movedOver(), 'moved over from here on');
        Assert.areEqual(written(center), written(JSON.deserializeUntyped(pieces()[0])), 'as given');
        List<Kvell_Access_Entry__c> entries = [SELECT Seq__c, Body__c FROM Kvell_Access_Entry__c ORDER BY Seq__c];
        Assert.areEqual(2, entries.size(), 'each entry');
        for (Integer i = 0; i < 2; i++) {
            Assert.areEqual(i, entries[i].Seq__c.intValue(), 'from the first place');
            Assert.areEqual(written(first[i]), written(record(entries[i].Body__c)), 'in order');
        }
        try {
            KvellAccessStore.moveOver(center, first);
            Assert.fail('a second time');
        } catch (KvellAccessStore.UnreadableException e) {
            Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Access__c], 'one record still');
        }
        assertRefused('insert', new Kvell_Access_Entry__c(Seq__c = 7, Body__c = '{}'), 'once it is done');
    }

    /** Takes out one made-up name, as an erasure would. */
    private class Without implements KvellAccessStore.TakesOut {
        public String takeOut(String text) {
            return text.replace('Ana Example', 'Former teacher');
        }
    }

    // Names go out of the copy too when it holds them and the records don't, or when it is all there is left, whose place then stays.
    @IsTest
    static void aPersonErasedIsTakenOutOfTheCopyByItself() {
        moveOver();
        change(record('{"zone":"America/New_York","positions":[{"Id":"q1","Title":"Lead"}]}'), record('{"What":"steppedDown"}'));
        String older = '{"zone":"America/New_York","parts":[{"Id":"p1","Name":"Ana Example House"}],"positions":[{"Id":"q1","Title":"Lead, Ana Example"}]}';
        copyInstead(older);
        KvellAccessStore.lock();
        KvellAccessStore.takeNamesOut(new Without());
        KvellTestAccess.assertCopied(true, 'an older copy written over');

        copyInstead(older);
        List<SObject> records = [SELECT Id FROM Kvell_Access__c];
        KvellTestAccess.past('delete', records);
        List<SObject> entries = [SELECT Id FROM Kvell_Access_Entry__c];
        KvellTestAccess.past('delete', entries);
        Assert.isFalse(KvellAccessStore.movedOver(), 'nothing else says it was moved over');
        KvellMove.holdForErasing();
        KvellMove.takeNamesOut(new Without());
        Kvell_Move__c kept = [SELECT Copy_1__c, Copy_Place__c FROM Kvell_Move__c];
        Assert.areEqual(
            written(record('{"zone":"America/New_York","parts":[{"Id":"p1","Name":"Former teacher House"}],"positions":[{"Id":"q1","Title":"Lead, Former teacher"}]}')),
            written(record(kept.Copy_1__c)), 'the names'
        );
        Assert.areEqual(0, kept.Copy_Place__c.intValue(), 'its place');
    }

    /** This copy in place of the one there, as a data tool would put it. */
    private static void copyInstead(String text) {
        KvellMove.pastInTest = true;
        update new Kvell_Move__c(Id = [SELECT Id FROM Kvell_Move__c].Id, Copy_1__c = text);
        KvellMove.pastInTest = false;
    }

    // A person erased is taken out of a title and a part's name, and of the entries that copied them; nothing else changes, in either.
    @IsTest
    static void aPersonErasedIsTakenOutOfTitlesAndNames() {
        moveOver();
        String held = '{"zone":"America/New_York","parts":[{"Id":"p1","Name":"Ana Example House"},{"Id":"Ana Example"},7],"positions":[{"Id":"Ana Example","Title":"Lead, Ana Example"},{"Title":null}],"letIns":"Ana Example"}';
        List<Map<String, Object>> made = new List<Map<String, Object>>{
            record('{"What":"addedPosition","Title":"Lead, Ana Example","User":"Ana Example"}'),
            record('{"What":"removedPart","Name":"Ana Example House","Part":"Ana Example","Positions":[{"Position":"q1","Title":"Ana Example"},{"Position":"q2"}]}'),
            record('{"What":"removedPart","Name":"Elsewhere","Positions":"Ana Example"}'),
            record('{"What":"steppedDown","Title":"Ana Example"}'),
            record('{"What":"moved","Parts":[{"Id":"p1","Name":"Ana Example House"},{"Id":"Ana Example"}],"Positions":[{"Id":"q1","Title":"Ana Example","Holders":[{"User":"Ana Example"}]}],"LeftOut":[{"User":"Ana Example"}]}'),
            record('{"What":"moved","Parts":"Ana Example","Positions":[7,{"Id":"Ana Example"}]}')
        };
        for (Map<String, Object> one : made) change(record(held), one);
        try {
            KvellAccessStore.takeNamesOut(new Without());
            Assert.fail('without a lock');
        } catch (KvellAccessStore.UnreadableException e) {
            Assert.isNotNull(e);
        }
        KvellAccessStore.lock();
        Map<String, Object> after = KvellAccessStore.takeNamesOut(new Without());
        String wanted = '{"zone":"America/New_York","parts":[{"Id":"p1","Name":"Former teacher House"},{"Id":"Ana Example"},7],"positions":[{"Id":"Ana Example","Title":"Lead, Former teacher"},{"Title":null}],"letIns":"Ana Example"}';
        Assert.areEqual(written(record(wanted)), written(JSON.deserializeUntyped(pieces()[0])), 'the records');
        Assert.areEqual(written(record(wanted).get('parts')), written(after.get('parts')), 'and as answered');
        KvellTestAccess.assertCopied(true, 'names taken out');
        List<String> bodies = new List<String>();
        for (Kvell_Access_Entry__c one : [SELECT Body__c FROM Kvell_Access_Entry__c ORDER BY Seq__c]) bodies.add(written(record(one.Body__c)));
        Assert.areEqual(new List<String>{
            written(record('{"What":"addedPosition","Title":"Lead, Former teacher","User":"Ana Example"}')),
            written(record('{"What":"removedPart","Name":"Former teacher House","Part":"Ana Example","Positions":[{"Position":"q1","Title":"Former teacher"},{"Position":"q2"}]}')),
            written(made[2]), written(made[3]),
            written(record('{"What":"moved","Parts":[{"Id":"p1","Name":"Former teacher House"},{"Id":"Ana Example"}],"Positions":[{"Id":"q1","Title":"Former teacher","Holders":[{"User":"Ana Example"}]}],"LeftOut":[{"User":"Ana Example"}]}')),
            written(made[5])
        }, bodies, 'the entries');
        Kvell_Access_Entry__c entry = [SELECT Id FROM Kvell_Access_Entry__c WHERE Seq__c = 0];
        assertRefused('update', new Kvell_Access_Entry__c(Id = entry.Id, Body__c = '{}'), 'once it is done');
    }

    // Each save keeps the records once more, whole however long, in the move's record: the one there is, or one made for it. A save put back takes its copy with it.
    @IsTest
    static void theCopyIsTheRecordsAfterEverySave() {
        moveOver();
        KvellAccessStore.most = 40;
        KvellTestAccess.assertCopied(false, 'before any save');
        for (Integer longest : new List<Integer>{ 130, 10, 90, 0 }) {
            change(new Map<String, Object>{ 'zone' => 'a'.repeat(longest) }, new Map<String, Object>{ 'What' => 'seen' });
            KvellTestAccess.assertCopied(true, longest + ' letters');
        }
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Move__c], 'one record, written over');
        Savepoint before = Database.setSavepoint();
        change(new Map<String, Object>{ 'zone' => 'b' }, new Map<String, Object>{ 'What' => 'seen' });
        Database.rollback(before);
        KvellTestAccess.assertCopied(true, 'a save put back');
        KvellAccessStore.takenInTest = true;
        try {
            change(new Map<String, Object>{ 'zone' => 'c' }, new Map<String, Object>{ 'What' => 'seen' });
            Assert.fail('the place was taken');
        } catch (DmlException e) {
            KvellTestAccess.assertCopied(true, 'a save refused');
        }
    }

    // Nobody changes the copy by hand, whoever they are, and what is found of the shares leaves it as it is.
    @IsTest
    static void nobodyChangesTheCopyByHand() {
        moveOver();
        change(new Map<String, Object>(), entry('u1'));
        Kvell_Move__c row = [SELECT Id FROM Kvell_Move__c];
        for (Kvell_Move__c byHand : new List<Kvell_Move__c>{ new Kvell_Move__c(Id = row.Id, Copy_1__c = '{}'), new Kvell_Move__c(Id = row.Id, Copy_Place__c = 7) }) {
            try {
                plainly('update', byHand);
                Assert.fail('changed by hand');
            } catch (DmlException e) {
                Assert.isTrue(e.getMessage().contains(KvellMove.NOT_BY_HAND), e.getMessage());
            }
        }
        KvellAccessStore.keepFound(Datetime.now(), '{}');
        KvellTestAccess.assertCopied(true, 'after the job kept what it found');
    }

    // The store puts nothing back for anyone but the way back in, whatever they locked.
    @IsTest
    static void theStorePutsNothingBackByItself() {
        moveOver();
        change(new Map<String, Object>(), entry('u1'));
        String before = kept();
        KvellAccessStore.lockToPutBack();
        try {
            KvellAccessStore.putBack(new Map<String, Object>(), new List<Object>{ entry('u1') });
            Assert.fail('put back');
        } catch (KvellAccessStore.UnreadableException e) {
            Assert.areEqual(before, kept(), 'nothing changed');
        }
    }

    // Two entries can't share a place, even past the triggers, and the next is always after the highest.
    @IsTest
    static void twoSavesCanNotShareAPlace() {
        moveOver();
        change(new Map<String, Object>(), entry('u1'));
        try {
            past('insert', new Kvell_Access_Entry__c(Seq__c = 0, Body__c = '{}'));
            Assert.fail('two entries in one place');
        } catch (DmlException e) {
            Assert.areEqual(StatusCode.DUPLICATE_VALUE, e.getDmlType(0), e.getMessage());
        }
        past('insert', new Kvell_Access_Entry__c(Seq__c = 41, Body__c = '{}'));
        change(new Map<String, Object>(), entry('u2'));
        Assert.areEqual(42, [SELECT Seq__c FROM Kvell_Access_Entry__c ORDER BY Seq__c DESC LIMIT 1].Seq__c.intValue(), 'after the highest');
    }

    // The copies an entry is found by, and the mark on a super admin made by one alone.
    @IsTest
    static void anEntryIsFoundByItsCopies() {
        moveOver();
        String user = UserInfo.getUserId();
        List<String> made = new List<String>{
            '{ "What": "removed", "User": "' + user + '" }',
            '{ "What": "approved", "Want": "super", "User": "' + user + '", "Alone": true }',
            '{ "What": "approved", "Want": "letIn", "User": "' + user + '", "Alone": true }',
            '{ "What": "approved", "Want": "super", "User": "' + user + '" }',
            '{ "What": "approved", "Want": "super", "User": "' + user + '", "Alone": "true" }',
            '{ "What": "asked", "Want": "super", "User": "' + user + '", "Alone": true }',
            '{ "What": "ended", "User": "an id too long to be anyone\'s" }',
            '{ "What": 7, "User": 7 }',
            '{}'
        };
        for (String one : made) change(new Map<String, Object>(), record(one));
        List<Kvell_Access_Entry__c> entries = [SELECT What__c, User__c, Alone__c FROM Kvell_Access_Entry__c ORDER BY Seq__c];
        for (Integer i = 0; i < made.size(); i++) {
            Assert.areEqual(i == 1, entries[i].Alone__c, made[i]);
            Assert.areEqual(i < 6 ? user : null, entries[i].User__c, made[i]);
        }
        Assert.areEqual('removed', entries[0].What__c, made[0]);
        Assert.isNull(entries[7].What__c, made[7]);
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Access_Entry__c WHERE What__c = 'removed' AND User__c = :user], 'found by both');
    }

    // The records and their entry are saved together or not at all, and the store's way past the triggers is closed again.
    @IsTest
    static void bothAreSavedOrNeither() {
        Kvell_Access__c row = moveOver();
        change(new Map<String, Object>{ 'zone' => 'America/New_York' }, entry('u1'));
        // The highest place there is, so Salesforce refuses the next entry once the record is already written.
        past('insert', new Kvell_Access_Entry__c(Seq__c = 999999999, Body__c = '{}'));
        String before = kept();
        try {
            change(new Map<String, Object>{ 'zone' => 'America/Chicago' }, entry('u2'));
            Assert.fail('saved with no place left');
        } catch (DmlException e) {
            Assert.areEqual(before, kept(), 'the record is as it was: ' + e.getMessage());
        }
        assertRefused('update', new Kvell_Access__c(Id = row.Id, Body_1__c = '{}'), 'after a save that failed');
        assertRefused('insert', new Kvell_Access_Entry__c(Seq__c = 7, Body__c = '{}'), 'after a save that failed');
    }

    // ---------- the text, read back as it was saved ----------

    // A field that is missing isn't one that is null, in the records or in their lists; and what is given stays as it was.
    @IsTest
    static void aMissingFieldIsNotANull() {
        Assert.areNotEqual(written(record('{ "a": null }')), written(record('{}')), 'the comparison itself');
        Assert.areNotEqual(written(record('{ "a": "Dana" }')), written(record('{ "a": "dana" }')), 'the comparison itself');
        moveOver();
        Map<String, Object> center = record('{ "users": null, "parts": [{ "Id": "c" }, { "Id": "C", "Under": null }, null, 7, "x"], "Note": "", "record": [{ "What": "x" }] }');
        String given = JSON.serialize(center);
        KvellAccessStore.lock();
        KvellAccessStore.save(center);
        Assert.areEqual(given, JSON.serialize(center), 'what was given');
        Map<String, Object> held = KvellAccessStore.read();
        Assert.isTrue(held.containsKey('users') && held.get('users') == null, 'null stays null');
        Assert.isFalse(held.containsKey('letIns'), 'missing stays missing');
        center.put('record', new List<Object>());
        Assert.areEqual(written(center), written(held), 'all of it');
        Assert.areEqual(written(center), written(KvellAccessStore.lock()), 'the same under the lock');
        // A stray `record` in the text itself is never handed on.
        past('update', new Kvell_Access__c(Id = [SELECT Id FROM Kvell_Access__c].Id, Body_1__c = '{"record":[{"What":"x"}]}'));
        Assert.areEqual('{"record":[]}', JSON.serialize(KvellAccessStore.read()), 'the entries are apart');
    }

    /**
     * Saves one long text and reads it back: exactly the same, no field starting or ending in white space or half a
     * character. Answers the fields.
     */
    private static List<String> assertKept(String note, String what) {
        Map<String, Object> center = new Map<String, Object>{ 'Note' => note };
        change(center, entry('u1'));
        List<String> held = pieces();
        String joined = '';
        for (String piece : held) {
            if (piece == null) continue;
            Assert.isTrue(piece.length() <= FIELD, what + ': a field holds ' + piece.length());
            for (Integer edge : new List<Integer>{ piece.charAt(0), piece.charAt(piece.length() - 1) }) Assert.isTrue(edge > 32 && edge < 127, what + ': a field ends at ' + edge);
            joined += piece;
        }
        Assert.isTrue(JSON.serialize(center).equals(joined), what + ': the text differs, ' + joined.length() + ' characters');
        Assert.isTrue(note.equals((String) KvellAccessStore.read().get('Note')), what + ': what is read differs');
        return held;
    }

    // An emoji (two characters to Apex) or white space where a field ends goes whole into the next one.
    @IsTest
    static void aCutNeverFallsInAnEmojiOrInSpaces() {
        moveOver();
        Integer opening = '{"Note":"'.length();
        String nbsp = String.fromCharArray(new List<Integer>{ 160 });
        // Each starts just before the first field's end, one straddling it.
        Map<String, String> awkward = new Map<String, String>{ 'an emoji' => EMOJI, 'many emoji' => EMOJI.repeat(20), 'spaces' => ' '.repeat(40), 'spaces that don\'t break' => nbsp.repeat(40) };
        for (String what : awkward.keySet()) {
            String middle = awkward.get(what);
            String note = 'a'.repeat(FIELD - opening - middle.length() / 2) + middle + 'b'.repeat(500);
            Integer edge = JSON.serialize(new Map<String, Object>{ 'Note' => note }).charAt(FIELD);
            Assert.isFalse(edge > 32 && edge < 127, what + ' isn\'t where the cut would fall, but ' + edge);
            List<String> held = assertKept(note, what);
            Assert.isTrue(held[0].length() < FIELD, what + ': the cut was moved back');
            Assert.isNotNull(held[1], what + ': the rest is in the second field');
            Assert.isNull(held[2], what + ': and that is all');
        }
        // A shorter text afterwards leaves nothing of the longer one behind.
        List<String> held = assertKept('short', 'a short text');
        Assert.isNull(held[1], 'the second field is empty again');
    }

    // The four fields' 524,288 characters are all used; one more is refused, and so is a text with nowhere to cut it.
    @IsTest
    static void aTextThatDoesNotFitIsRefused() {
        moveOver();
        Integer around = '{"Note":""}'.length();
        List<String> held = assertKept('a'.repeat(4 * FIELD - around), 'as much as fits');
        Assert.areEqual(FIELD, held[3].length(), 'the last field is full');
        held = null;
        change(new Map<String, Object>{ 'Note' => 'short' }, entry('u1'));
        KvellAccessStore.lock();
        assertNotSaved(new Map<String, Object>{ 'Note' => 'a'.repeat(4 * FIELD - around + 1), 'record' => new List<Object>{ entry('u1') } }, 'one more');
        KvellAccessStore.lock();
        assertNotSaved(new Map<String, Object>{ 'Note' => 'a'.repeat(FIELD - around) + ' '.repeat(FIELD + 10), 'record' => new List<Object>{ entry('u1') } }, 'nothing but spaces for a whole field');
        logUsed('Texts that fill the fields');
    }

    // An entry too long for its field refuses the whole change; one that just fits is kept.
    @IsTest
    static void anEntryThatDoesNotFitIsRefused() {
        moveOver();
        Integer around = '{"What":""}'.length();
        Map<String, Object> longest = new Map<String, Object>{ 'What' => 'a'.repeat(FIELD - around) };
        change(new Map<String, Object>(), longest);
        Assert.areEqual(FIELD, [SELECT Body__c FROM Kvell_Access_Entry__c].Body__c.length(), 'one that just fits');
        KvellAccessStore.lock();
        assertNotSaved(new Map<String, Object>{ 'zone' => 'x', 'record' => new List<Object>{ new Map<String, Object>{ 'What' => 'a'.repeat(FIELD - around + 1) } } }, 'one more');
    }

    // ---------- a center after five years ----------

    /** An id of this length, as long as the real ones. */
    private static String madeId(String kind, Integer n, Integer length) {
        return kind + String.valueOf(n).leftPad(length - kind.length(), '0');
    }

    /** 60 departments under 8 divisions; 800 users, 500 of them removed; 120 positions of 5; let-ins, and 336,000 characters in all. */
    private static Map<String, Object> fiveYears() {
        List<Object> parts = new List<Object>();
        for (Integer i = 0; i < 68; i++) parts.add(new Map<String, Object>{ 'Id' => madeId('a01', i, 18), 'Under' => i < 8 ? null : madeId('a01', Math.mod(i, 8), 18) });
        List<Object> users = new List<Object>();
        for (Integer i = 0; i < 800; i++) users.add(new Map<String, Object>{ 'Id' => madeId('005', i, 18), 'Person' => madeId('p', i, 32), 'Super' => i < 3, 'Removed' => i >= 300 });
        List<Object> positions = new List<Object>();
        for (Integer i = 0; i < 120; i++) {
            List<Object> holders = new List<Object>();
            for (Integer h = 0; h < 5; h++) holders.add(new Map<String, Object>{ 'User' => madeId('005', i + h, 18), 'From' => '2026-12-01', 'To' => null });
            positions.add(new Map<String, Object>{ 'Id' => madeId('h', i, 32), 'Part' => madeId('a01', Math.mod(i, 68), 18), 'Title' => 'Director', 'Holders' => holders });
        }
        List<Object> letIns = new List<Object>();
        for (Integer i = 0; i < 1450; i++) {
            letIns.add(new Map<String, Object>{ 'Id' => madeId('l', i, 32), 'User' => madeId('005', Math.mod(i, 800), 18), 'Part' => madeId('a01', Math.mod(i, 68), 18), 'From' => '2026-12-01', 'To' => '2026-12-31' });
        }
        Map<String, Object> center = new Map<String, Object>{ 'zone' => 'America/New_York', 'parts' => parts, 'users' => users, 'positions' => positions, 'letIns' => letIns, 'requests' => new List<Object>(), 'Note' => '' };
        center.put('Note', 'x'.repeat(336000 - JSON.serialize(center).length()));
        return center;
    }

    // 336,000 characters are kept exactly, and read within what the design allows; the log says what each step took.
    @IsTest
    static void aLargeCenterIsKeptWithinTheLimits() {
        moveOver();
        Map<String, Object> center = fiveYears();
        String text = JSON.serialize(center);
        Assert.areEqual(336000, text.length(), 'as large as the design says');
        logUsed('Before the large center is saved');
        change(center, entry('u1'));
        logUsed('The large center saved');
        center = null;
        Assert.isTrue(text.equals(String.join(new List<String>{ pieces()[0], pieces()[1], pieces()[2] }, '')), 'the text differs');
        Assert.isNull(pieces()[3], 'it takes three fields');
        text = null;

        Test.startTest();
        Integer heap = Limits.getHeapSize();
        Integer cpu = Limits.getCpuTime();
        Map<String, Object> held = KvellAccessStore.read();
        cpu = Limits.getCpuTime() - cpu;
        heap = Limits.getHeapSize() - heap;
        String took = 'Reading 336,000 characters: heap ' + heap + ', CPU ' + cpu;
        System.debug(LoggingLevel.INFO, took);
        Integer asked = Limits.getCpuTime();
        String said = KvellMay.may(held, madeId('005', 4, 18), new Map<String, Object>{ 'do' => 'open', 'part' => madeId('a01', 0, 18) }, '2026-12-23');
        System.debug(LoggingLevel.INFO, 'One question of it: CPU ' + (Limits.getCpuTime() - asked));
        Set<String> parts = new Set<String>();
        for (Integer i = 0; i < 68; i++) parts.add(madeId('a01', i, 18));
        asked = Limits.getCpuTime();
        Map<String, Set<String>> open = KvellMay.whoOpens(held, parts, '2026-12-23');
        System.debug(LoggingLevel.INFO, 'Who opens each of its departments: CPU ' + (Limits.getCpuTime() - asked) + ', heap ' + Limits.getHeapSize());
        Test.stopTest();
        // Past half a second or 3 MB, the design moves ended let-ins out of the records ("Limits"). Time varies from run to
        // run, and a center's own deploy runs this too, so only four times that fails here.
        Assert.isTrue(cpu <= 2000, 'over two seconds. ' + took);
        Assert.isTrue(heap <= 3000000, 'over 3 MB. ' + took);
        Assert.areEqual('yes', said, 'the question is answered from it');
        Assert.isTrue(open.size() == 68 && open.get(madeId('a01', 0, 18)).contains(madeId('005', 4, 18)), 'and so is who opens what');
        Assert.areEqual(800, ((List<Object>) held.get('users')).size(), 'every user');
        Assert.areEqual(1450, ((List<Object>) held.get('letIns')).size(), 'every let-in');
        logUsed('The large center read');
    }

    // ---------- every center of the shared tables ----------

    /**
     * Saves and reads back every center of one shared table whose turn it is: each takes four queries, and Salesforce
     * allows a test 100, so a turn plays 22 at most (salesforce/metadata.test.js counts them). One that isn't a record can't be saved, so its text is put in the field, and nothing is read.
     */
    private static void playTurn(String file, String name, Integer turn, Integer turns) {
        String text = [SELECT Body FROM StaticResource WHERE Name = :file LIMIT 1].Body.toString();
        Integer at = text.indexOf('\n    "cases": [\n');
        Assert.isTrue(at > 0, 'the table has no list of cases where it should be');
        // The centers alone, with the comma after them taken off and the table closed.
        Map<String, Object> centers = (Map<String, Object>) record(text.substring(0, at).trim().removeEnd(',') + '}').get(name);
        text = null;
        Kvell_Access__c row = moveOver();
        List<String> wrong = new List<String>();
        List<String> names = new List<String>(centers.keySet());
        Integer played = 0;
        for (Integer i = turn; i < names.size(); i += turns) {
            Object given = centers.get(names[i]);
            if (name == 'bases') {
                // A door case's center has its access records inside its state, or none when it isn't moved over.
                Map<String, Object> state = (Map<String, Object>) ((Map<String, Object>) given).get('state');
                if (!state.containsKey('access')) continue;
                given = state.get('access');
            }
            played++;
            if (given instanceof Map<String, Object>) {
                Map<String, Object> center = (Map<String, Object>) given;
                change(center, entry('u1'));
                center.put('record', new List<Object>());
                String saved = written(center);
                String held = written(KvellAccessStore.read());
                if (!saved.equals(held)) wrong.add(names[i] + ': ' + held + ', not ' + saved);
            } else {
                past('update', new Kvell_Access__c(Id = row.Id, Body_1__c = JSON.serialize(given), Body_2__c = null));
                if (KvellAccessStore.read() != null) wrong.add(names[i] + ' was read');
                past('update', new Kvell_Access__c(Id = row.Id, Body_1__c = '{}'));
            }
        }
        Assert.isTrue(played > 0, 'the table has no centers for this turn');
        Assert.areEqual('', String.join(wrong, '\n').left(20000), wrong.size() + ' of ' + played + ' centers in this turn differ');
        logUsed(file + ', turn ' + turn + ', ' + played + ' centers');
    }

    @IsTest
    static void theQuestionsCentersTurn0() {
        playTurn('KvellAccessCases', 'centers', 0, 3);
    }

    @IsTest
    static void theQuestionsCentersTurn1() {
        playTurn('KvellAccessCases', 'centers', 1, 3);
    }

    @IsTest
    static void theQuestionsCentersTurn2() {
        playTurn('KvellAccessCases', 'centers', 2, 3);
    }

    @IsTest
    static void theChangesCentersTurn0() {
        playTurn('KvellAccessChangeCases', 'centers', 0, 9);
    }

    @IsTest
    static void theChangesCentersTurn1() {
        playTurn('KvellAccessChangeCases', 'centers', 1, 9);
    }

    @IsTest
    static void theChangesCentersTurn2() {
        playTurn('KvellAccessChangeCases', 'centers', 2, 9);
    }

    @IsTest
    static void theChangesCentersTurn3() {
        playTurn('KvellAccessChangeCases', 'centers', 3, 9);
    }

    @IsTest
    static void theChangesCentersTurn4() {
        playTurn('KvellAccessChangeCases', 'centers', 4, 9);
    }

    @IsTest
    static void theChangesCentersTurn5() {
        playTurn('KvellAccessChangeCases', 'centers', 5, 9);
    }

    @IsTest
    static void theChangesCentersTurn6() {
        playTurn('KvellAccessChangeCases', 'centers', 6, 9);
    }

    @IsTest
    static void theChangesCentersTurn7() {
        playTurn('KvellAccessChangeCases', 'centers', 7, 9);
    }

    @IsTest
    static void theChangesCentersTurn8() {
        playTurn('KvellAccessChangeCases', 'centers', 8, 9);
    }

    @IsTest
    static void theDoorsCentersTurn0() {
        playTurn('KvellAccessDoorCases', 'bases', 0, 5);
    }

    @IsTest
    static void theDoorsCentersTurn1() {
        playTurn('KvellAccessDoorCases', 'bases', 1, 5);
    }

    @IsTest
    static void theDoorsCentersTurn2() {
        playTurn('KvellAccessDoorCases', 'bases', 2, 5);
    }

    @IsTest
    static void theDoorsCentersTurn3() {
        playTurn('KvellAccessDoorCases', 'bases', 3, 5);
    }

    @IsTest
    static void theDoorsCentersTurn4() {
        playTurn('KvellAccessDoorCases', 'bases', 4, 5);
    }
}
