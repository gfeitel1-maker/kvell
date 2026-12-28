/**
 * Tests for locations (D119, D126, D128): two locations in one Salesforce, alike down to a teacher of
 * the same name and address in each, so anything read, saved, undone or sent across the line between
 * them fails a test here. Every record is invented. The comment above each test names the protocol
 * statements it proves.
 */
@IsTest
private class KvellLocationsTest {
    private static final Date MONDAY = Date.newInstance(2026, 12, 7);
    private static final String ELSEWHERE = 'That belongs to another location. Nothing was saved.';

    @TestSetup
    private static void twoLocations() {
        // Maple is made first, so "the first by Id" (Maple) and "the first by name" (Birch) differ.
        KvellTestLocations.fill(KvellTestLocations.add('Maple Example', 'America/Los_Angeles'));
        KvellTestLocations.fill(KvellTestLocations.add('Birch Example', 'America/New_York'));
    }

    private static Id location(String name) {
        return [SELECT Id FROM Kvell_Center__c WHERE Name = :name].Id;
    }

    private static Id birch() {
        return location('Birch Example');
    }

    private static Id maple() {
        return location('Maple Example');
    }

    private static void removeEverything() {
        for (String o : new List<String>{
            'Kvell_Cover__c', 'Kvell_Usual_Block__c', 'Kvell_Program_Day__c', 'Kvell_Program__c', 'Kvell_Special_Day__c', 'Kvell_Request__c',
            'Kvell_Message_Template__c', 'Kvell_Calendar_Event__c', 'Kvell_Teacher__c', 'Kvell_Room_Age_Group__c', 'Kvell_Room__c', 'Kvell_Age_Group__c', 'Kvell_Center__c'
        }) {
            delete Database.query('SELECT Id FROM ' + o);
        }
    }

    private static User admin() {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvloc', Email = 'kvell.locations@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = 'Dana',
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.locations.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'].Id);
        }
        return u;
    }

    private static String fresh() {
        return JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '');
    }

    private static Map<String, Object> change(Object location, List<Object> steps) {
        return new Map<String, Object>{ 'label' => 'A change', 'area' => 'Setup', 'action' => 'Changed', 'seen' => fresh(), 'location' => location, 'steps' => steps };
    }

    private static Map<String, Object> send(Object location, List<Object> steps) {
        return KvellController.applyChange(JSON.serialize(change(location, steps)));
    }

    private static Map<String, Object> create(String o, Map<String, Object> fields) {
        return new Map<String, Object>{ 'op' => 'create', 'o' => o, 'ref' => 'r0', 'name' => 'It', 'fields' => fields };
    }

    private static Map<String, Object> step(String op, String o, Id id, Map<String, Object> fields) {
        return new Map<String, Object>{ 'op' => op, 'o' => o, 'id' => id, 'name' => 'It', 'fields' => fields };
    }

    // ---------- loading ----------

    // DATA-39 DATA-40
    @IsTest
    static void aLoadReadsOneLocationAndNothingOfAnotherButItsName() {
        Map<String, Object> maples;
        Map<String, Object> firsts;
        Map<String, Object> strangers;
        Id mapleId = maple();
        Id birchId = birch();
        User someone = admin();
        Test.startTest(); // three loads have a count of queries of their own, apart from the look-ups below
        System.runAs(someone) {
            maples = KvellController.loadCenter(MONDAY, MONDAY.addDays(6), mapleId, null);
            firsts = KvellController.loadCenter(MONDAY, MONDAY.addDays(6), null, null);
            strangers = KvellController.loadCenter(MONDAY, MONDAY.addDays(6), 'not a location', null);
        }
        Test.stopTest();
        Assert.areEqual(mapleId, maples.get('location'));
        Assert.areEqual(birchId, firsts.get('location'), 'the first by name, not by Id');
        Assert.areEqual(birchId, strangers.get('location'), 'one that can\'t be opened falls back to the first');
        List<Map<String, Object>> locations = (List<Map<String, Object>>) maples.get('locations');
        Assert.areEqual(2, locations.size());
        Assert.areEqual('Birch Example', locations[0].get('name'));
        Assert.areEqual(mapleId, locations[1].get('id'));
        Map<String, List<SObject>> records = (Map<String, List<SObject>>) maples.get('records');
        for (String key : records.keySet()) {
            Assert.areEqual(1, records.get(key).size(), key + ' of one location only');
            Set<Id> ids = new Set<Id>{ records.get(key)[0].Id };
            Assert.areEqual(mapleId, KvellLocations.of(ids).values()[0], key);
        }
        Assert.areEqual(19, records.size(), 'every list is checked');
    }

    // DATA-40
    @IsTest
    static void aRequestChangingOneOfAnotherLocationNeverBringsItIn() {
        Id birchId = birch();
        Kvell_Request__c mine = new Kvell_Request__c(Id = KvellTestLocations.one('Kvell_Request__c', birchId), Replaces__c = KvellTestLocations.one('Kvell_Request__c', maple()));
        update mine;
        Map<String, List<SObject>> records;
        System.runAs(admin()) {
            records = (Map<String, List<SObject>>) KvellController.loadCenter(MONDAY, MONDAY, birchId, null).get('records');
        }
        Assert.areEqual(1, records.get('requests').size());
    }

    // DATA-40
    @IsTest
    static void withNoLocationYetALoadIsEmpty() {
        removeEverything();
        Map<String, Object> loaded;
        System.runAs(admin()) {
            loaded = KvellController.loadCenter(MONDAY, MONDAY, null, null);
        }
        Assert.isNull(loaded.get('location'));
        Assert.areEqual(0, ((List<Object>) loaded.get('locations')).size());
        Assert.areEqual(0, ((Map<String, List<SObject>>) loaded.get('records')).get('centers').size());
    }

    // ---------- the door ----------

    // HIST-21 HIST-22
    @IsTest
    static void aNewRecordBelongsToTheLocationTheChangeIsAt() {
        Id mapleId = maple();
        Map<String, Object> result;
        System.runAs(admin()) {
            result = send(mapleId, new List<Object>{ create('Kvell_Room__c', new Map<String, Object>{ 'Name' => 'Twos', 'Active__c' => true, 'Child_Count__c' => 6 }) });
        }
        Assert.areEqual(true, result.get('ok'), String.valueOf(result));
        Assert.areEqual(mapleId, [SELECT Center__c FROM Kvell_Room__c WHERE Name = 'Twos'].Center__c);
        Assert.areEqual(mapleId, [SELECT Center__c FROM Kvell_Change__c].Center__c, 'and so does its history entry');
    }

    // HIST-22
    @IsTest
    static void aChangeThatDoesNotSayWhichLocationIsRefusedNeverGuessed() {
        Map<String, Object> unsaid;
        Map<String, Object> unknown;
        List<Object> steps = new List<Object>{ create('Kvell_Teacher__c', new Map<String, Object>{ 'Name' => 'New Example', 'Role__c' => 'Lead' }) };
        Id gone = KvellTestLocations.add('Cedar Example', 'America/New_York');
        delete new Kvell_Center__c(Id = gone);
        System.runAs(admin()) {
            unsaid = send(null, steps);
            unknown = send(gone, steps);
        }
        Assert.areEqual('That didn\'t go through. Please reload the page and try again. Nothing was saved.', unsaid.get('message'));
        Assert.areEqual('That location isn\'t available. Please reload the page. Nothing was saved.', unknown.get('message'));
        removeEverything();
        Map<String, Object> none;
        System.runAs(admin()) {
            none = send(null, steps);
        }
        Assert.areEqual('Please set up your center first, in Setup. Nothing was saved.', none.get('message'));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Teacher__c WHERE Name = 'New Example']);
    }

    // HIST-21 D126
    @IsTest
    static void aChangeThatRemovesAnotherLocationsRecordIsRefusedWhateverItIs() {
        Id there = maple();
        List<Object> steps = new List<Object>();
        for (String o : KvellTestLocations.KINDS) steps.add(step('delete', o, KvellTestLocations.one(o, there), new Map<String, Object>()));
        Test.startTest();
        refused(birch(), steps);
        Test.stopTest();
    }

    // HIST-21 D126
    @IsTest
    static void aChangeThatChangesAnotherLocationsRecordIsRefusedWhateverItIs() {
        Id there = maple();
        List<Object> steps = new List<Object>();
        for (String o : KvellTestLocations.KINDS) steps.add(step('update', o, KvellTestLocations.one(o, there), new Map<String, Object>()));
        steps.add(step('update', 'Kvell_Center__c', there, new Map<String, Object>{ 'Name' => 'Taken over' }));
        Test.startTest();
        refused(birch(), steps);
        Test.stopTest();
    }

    // HIST-21 D126
    @IsTest
    static void aChangeThatPointsAtAnotherLocationsRecordIsRefusedWhateverItIs() {
        Id here = birch();
        Id there = maple();
        Id myTeacher = KvellTestLocations.one('Kvell_Teacher__c', here);
        Id myRoom = KvellTestLocations.one('Kvell_Room__c', here);
        Id theirTeacher = KvellTestLocations.one('Kvell_Teacher__c', there);
        Id theirRoom = KvellTestLocations.one('Kvell_Room__c', there);
        Id theirGroup = KvellTestLocations.one('Kvell_Age_Group__c', there);
        Id theirProgram = KvellTestLocations.one('Kvell_Program__c', there);
        Test.startTest();
        Map<String, Object> cover = new Map<String, Object>{ 'op' => 'cover', 'date' => '2026-12-08', 'start' => '09:00', 'end' => '10:00' };
        Map<String, Object> theirs = cover.clone();
        theirs.putAll(new Map<String, Object>{ 'teacherId' => theirTeacher, 'roomId' => myRoom });
        Map<String, Object> inTheirs = cover.clone();
        inTheirs.putAll(new Map<String, Object>{ 'teacherId' => myTeacher, 'roomId' => theirRoom });
        Map<String, Object> atTheirs = cover.clone();
        atTheirs.putAll(new Map<String, Object>{ 'teacherId' => myTeacher, 'programId' => theirProgram });
        refused(here, new List<Object>{
            theirs, inTheirs, atTheirs,
            new Map<String, Object>{ 'op' => 'links', 'kind' => 'roomAgeGroups', 'parent' => myRoom, 'wanted' => new List<Object>{ theirGroup } },
            new Map<String, Object>{ 'op' => 'links', 'kind' => 'roomAgeGroups', 'parent' => theirRoom, 'wanted' => new List<Object>() },
            new Map<String, Object>{ 'op' => 'links', 'kind' => 'specialDayRooms', 'parent' => KvellTestLocations.one('Kvell_Special_Day__c', here), 'wanted' => new List<Object>{ theirRoom } },
            create('Kvell_Usual_Block__c', new Map<String, Object>{ 'Teacher__c' => myTeacher, 'Room__c' => theirRoom, 'Kind__c' => 'Room', 'Weekday__c' => 'Monday', 'Start_Time__c' => '09:00', 'End_Time__c' => '10:00' }),
            create('Kvell_Usual_Block__c', new Map<String, Object>{ 'Teacher__c' => theirTeacher, 'Kind__c' => 'Break', 'Weekday__c' => 'Monday', 'Start_Time__c' => '09:00', 'End_Time__c' => '10:00' }),
            create('Kvell_Override__c', new Map<String, Object>{ 'Room__c' => theirRoom, 'Date__c' => '2026-12-08', 'Start_Time__c' => '09:00', 'End_Time__c' => '10:00' }),
            create('Kvell_Absence__c', new Map<String, Object>{ 'Teacher__c' => myTeacher, 'Date__c' => '2026-12-09', 'Request__c' => KvellTestLocations.one('Kvell_Request__c', there) }),
            create('Kvell_Message__c', new Map<String, Object>{ 'Teacher__c' => theirTeacher, 'Status__c' => 'Draft' }),
            create('Kvell_Request__c', new Map<String, Object>{ 'Teacher__c' => theirTeacher, 'Status__c' => 'New' }),
            create('Kvell_Program__c', new Map<String, Object>{ 'Name' => 'Art', 'Room__c' => theirRoom, 'Start_Time__c' => '09:00', 'End_Time__c' => '10:00', 'Staff_Needed__c' => 1 }),
            create('Kvell_Program_Day__c', new Map<String, Object>{ 'Program__c' => theirProgram, 'Date__c' => '2026-12-09' }),
            create('Kvell_Room__c', new Map<String, Object>{ 'Name' => 'Moved', 'Child_Count__c' => 4, 'Center__c' => there }),
            step('update', 'Kvell_Request__c', KvellTestLocations.one('Kvell_Request__c', here), new Map<String, Object>{ 'Replaces__c' => KvellTestLocations.one('Kvell_Request__c', there) }),
            step('update', 'Kvell_Program__c', KvellTestLocations.one('Kvell_Program__c', here), new Map<String, Object>{ 'Age_Group__c' => theirGroup }),
            step('update', 'Kvell_Room__c', myRoom, new Map<String, Object>{ 'Center__c' => there })
        });
    }

    /** Each step, on its own and after one that would save, is refused with nothing saved. */
    private static void refused(Id here, List<Object> steps) {
        Id myRoom = KvellTestLocations.one('Kvell_Room__c', here);
        System.runAs(admin()) {
            for (Object s : steps) {
                Map<String, Object> result = send(here, new List<Object>{ step('update', 'Kvell_Room__c', myRoom, new Map<String, Object>{ 'Child_Count__c' => 99 }), s });
                Assert.areEqual('refused', result.get('kind'), JSON.serialize(s));
                Assert.areEqual(ELSEWHERE, result.get('message'), JSON.serialize(s));
            }
        }
        Assert.areEqual(8, [SELECT Child_Count__c FROM Kvell_Room__c WHERE Id = :myRoom].Child_Count__c);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c], 'no history entry');
    }

    // HIST-21
    @IsTest
    static void whatAStepTakesWithItIsHeldToTheLocationToo() {
        // Only a record saved outside Kvell could cross the line; the door still refuses to take it along.
        Id here = birch();
        Id there = maple();
        Id theirDay = KvellTestLocations.one('Kvell_Program_Day__c', there);
        Id gym = KvellTestLocations.one('Kvell_Program__c', here);
        update new Kvell_Program_Day__c(Id = theirDay, Program__c = gym);
        Map<String, Object> result;
        System.runAs(admin()) {
            result = send(here, new List<Object>{ step('delete', 'Kvell_Program__c', gym, new Map<String, Object>()) });
        }
        // The removed day can't be read any more, but what it was is in what the change touched.
        Assert.areEqual(ELSEWHERE, result.get('message'), String.valueOf(result));
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Program_Day__c WHERE Id = :theirDay]);
    }

    // SETUP-98 HIST-22 HIST-23 ACCESS-44
    @IsTest
    static void aLocationIsAddedOnItsOwnAndCanNotBeUndone() {
        Map<String, Object> cedar = create('Kvell_Center__c', new Map<String, Object>{
            'Name' => 'Cedar Example', 'Open_Time__c' => '07:00', 'Close_Time__c' => '18:00', 'Open_Weekdays__c' => 'Monday', 'Time_Zone__c' => 'America/Chicago'
        });
        Id here = birch();
        Map<String, Object> added;
        Map<String, Object> undone;
        Map<String, Object> late;
        Map<String, Object> mixed;
        Map<String, Object> second;
        System.runAs(admin()) {
            late = send(here, new List<Object>{ step('update', 'Kvell_Room__c', KvellTestLocations.one('Kvell_Room__c', here), new Map<String, Object>{ 'Child_Count__c' => 9 }), cedar });
            mixed = send(here, new List<Object>{ cedar, step('update', 'Kvell_Room__c', KvellTestLocations.one('Kvell_Room__c', here), new Map<String, Object>{ 'Child_Count__c' => 9 }) });
            Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Center__c]);
            second = send(null, new List<Object>{ cedar });
            added = send(here, new List<Object>{ cedar });
            undone = KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => added.get('entryId'), 'location' => ((Map<String, Object>) added.get('ids')).get('r0') }));
        }
        Assert.areEqual('A new location is added on its own. Nothing was saved.', late.get('message'));
        Assert.areEqual(ELSEWHERE, mixed.get('message'));
        Assert.areEqual('That didn\'t go through. Please reload the page and try again. Nothing was saved.', second.get('message'), 'a first setup left open makes no second');
        Assert.areEqual(true, added.get('ok'), String.valueOf(added));
        Id cedarId = location('Cedar Example');
        Assert.isTrue([SELECT Only_People_Chosen__c FROM Kvell_Center__c WHERE Id = :cedarId].Only_People_Chosen__c, 'kept to the people chosen');
        Assert.areEqual(cedarId, [SELECT Center__c FROM Kvell_Change__c WHERE Id = :(String) added.get('entryId')].Center__c);
        Assert.areEqual('Adding a location can\'t be undone. An empty one can be removed in Setup.', undone.get('message'));
    }

    // HIST-23
    @IsTest
    static void undoStaysInItsLocation() {
        Id mapleId = maple();
        Id birchId = birch();
        Id room = KvellTestLocations.one('Kvell_Room__c', mapleId);
        Map<String, Object> wrong;
        Map<String, Object> right;
        System.runAs(admin()) {
            Map<String, Object> result = send(mapleId, new List<Object>{ step('update', 'Kvell_Room__c', room, new Map<String, Object>{ 'Child_Count__c' => 11 }) });
            Assert.areEqual(true, result.get('ok'), String.valueOf(result));
            wrong = KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => result.get('entryId'), 'location' => birchId }));
            Assert.areEqual(11, [SELECT Child_Count__c FROM Kvell_Room__c WHERE Id = :room].Child_Count__c);
            right = KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => result.get('entryId'), 'location' => mapleId }));
        }
        Assert.areEqual('That belongs to another location. Nothing was undone.', wrong.get('message'));
        Assert.areEqual(true, right.get('ok'), String.valueOf(right));
        Assert.areEqual(8, [SELECT Child_Count__c FROM Kvell_Room__c WHERE Id = :room].Child_Count__c);
        for (Kvell_Change__c e : [SELECT Center__c FROM Kvell_Change__c]) Assert.areEqual(mapleId, e.Center__c);
    }

    /** A history entry of the admin's at Birch, as if a change had touched these records: what Undo would act on. */
    private static Map<String, Object> undoing(User who, List<Object> records, Datetime madeAt) {
        Map<String, Object> answer;
        Id here = birch();
        System.runAs(who) {
            Kvell_Change__c entry = new Kvell_Change__c(Center__c = here, Label__c = 'A change', Area__c = 'Rooms', Action__c = 'Changed', Records__c = JSON.serialize(records));
            insert entry;
            Test.setCreatedDate(entry.Id, madeAt);
            answer = KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => entry.Id, 'location' => here }));
        }
        return answer;
    }

    // HIST-21 HIST-23
    @IsTest
    static void undoOfAnEntryNamingAnotherLocationsRecordNeverReachesIt() {
        // Made after the entry would be, so reaching it would say who changed it, and when.
        Id theirs = KvellTestLocations.one('Kvell_Room__c', maple());
        User dana = admin();
        Map<String, Object> answer;
        Id here = birch();
        System.runAs(dana) {
            Kvell_Change__c entry = new Kvell_Change__c(Center__c = here, Label__c = 'A change', Area__c = 'Rooms', Action__c = 'Changed', Records__c = JSON.serialize(new List<Object>{
                new Map<String, Object>{ 'o' => 'Kvell_Room__c', 'id' => theirs, 'op' => 'update', 'name' => 'It', 'before' => new Map<String, Object>{ 'Child_Count__c' => 1 }, 'after' => new Map<String, Object>{ 'Child_Count__c' => 8 } }
            }));
            insert entry;
            Test.setCreatedDate(entry.Id, Datetime.now().addDays(-1));
            answer = KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => entry.Id, 'location' => here }));
        }
        Assert.areEqual('That belongs to another location. Nothing was undone.', answer.get('message'), String.valueOf(answer));
        Assert.areEqual(8, [SELECT Child_Count__c FROM Kvell_Room__c WHERE Id = :theirs].Child_Count__c);
    }

    // HIST-21 HIST-23
    @IsTest
    static void undoThatWouldTakeAwayAnotherLocationsRecordIsRefused() {
        // Only a record saved outside Kvell could hold another location's; the entry itself doesn't name it.
        Id gym = KvellTestLocations.one('Kvell_Program__c', birch());
        Id theirs = KvellTestLocations.one('Kvell_Room__c', maple());
        update new Kvell_Program__c(Id = gym, Place__c = null, Room__c = theirs);
        // The change being undone made a second after that save: in its very second, the save (someone
        // else's, the test's own person) would count as after the change (HIST-3), and Undo would say so first.
        Datetime madeAt = [SELECT LastModifiedDate FROM Kvell_Program__c WHERE Id = :gym].LastModifiedDate.addSeconds(1);
        Map<String, Object> answer = undoing(admin(), new List<Object>{
            new Map<String, Object>{ 'o' => 'Kvell_Program__c', 'id' => gym, 'op' => 'update', 'name' => 'Gym', 'before' => new Map<String, Object>{ 'Place__c' => 'Gym', 'Room__c' => null }, 'after' => new Map<String, Object>{ 'Place__c' => null } }
        }, madeAt);
        Assert.areEqual('That belongs to another location. Nothing was undone.', answer.get('message'), String.valueOf(answer));
        Assert.areEqual(theirs, [SELECT Room__c FROM Kvell_Program__c WHERE Id = :gym].Room__c);
    }

    // HIST-21
    @IsTest
    static void whereARecordBelongsIsToldThoughTheAdminCanNotSeeIt() {
        Id there = maple();
        // Someone who can read nothing of Kvell's: every lookup must still say where the record belongs.
        User nobody = admin();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            delete [SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :nobody.Id AND PermissionSet.Name = 'Kvell_Admin'];
        }
        Set<Id> theirs = new Set<Id>{ there };
        for (String o : KvellTestLocations.KINDS) theirs.add(KvellTestLocations.one(o, there));
        Map<Id, Id> found;
        System.runAs(nobody) {
            found = KvellLocations.of(theirs);
        }
        for (Id id : theirs) Assert.areEqual(there, found.get(id), String.valueOf(id.getSObjectType()));
    }

    // HIST-21
    @IsTest
    static void anIdThatIsNowhereIsRefusedInTheSameWordsAndOneRemovedIsSaidToBe() {
        Id here = birch();
        Id mine = KvellTestLocations.one('Kvell_Absence__c', here);
        delete new Kvell_Absence__c(Id = mine);
        String prefix = Kvell_Room__c.SObjectType.getDescribe().getKeyPrefix();
        Map<String, Object> nowhere;
        Map<String, Object> removed;
        System.runAs(admin()) {
            nowhere = send(here, new List<Object>{ step('update', 'Kvell_Room__c', Id.valueOf(prefix + '000000000001'), new Map<String, Object>{ 'Child_Count__c' => 9 }) });
            removed = send(here, new List<Object>{ step('delete', 'Kvell_Absence__c', mine, new Map<String, Object>()) });
        }
        Assert.areEqual(ELSEWHERE, nowhere.get('message'));
        Assert.isTrue(((String) removed.get('message')).contains('removed by someone else'), String.valueOf(removed));
    }

    // DATA-41
    @IsTest
    static void aLocationWithTeachersOrRoomsCanNotBeDeleted() {
        Id birchId = birch();
        String why = 'This location still has teachers, rooms or time-off requests, so it can\'t be removed.';
        Assert.isTrue(Database.delete(birchId, false).getErrors()[0].getMessage().contains(why));
        delete [SELECT Id FROM Kvell_Cover__c];
        delete [SELECT Id FROM Kvell_Usual_Block__c];
        delete [SELECT Id FROM Kvell_Teacher__c WHERE Center__c = :birchId];
        Assert.isTrue(Database.delete(birchId, false).getErrors()[0].getMessage().contains(why), 'rooms alone');
        removeEverything();
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Center__c], 'with none, it can be');
    }

    // ACCESS-41 HIST-10. That nobody else can is the object's own sharing, checked in salesforce/metadata.test.js: a
    // deploy that changes sharing runs these tests before the change takes hold.
    @IsTest
    static void aSupportCodesDetailIsReadByThePersonItWasFor() {
        System.runAs(admin()) {
            String code = KvellAnswers.supportCode('Changed Ana Example', new NullPointerException());
            Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Support_Log__c WHERE Code__c = :code WITH USER_MODE]);
        }
    }

    // HIST-23
    @IsTest
    static void undoMakesARemovedRecordAgainInItsLocation() {
        Id mapleId = maple();
        Id day = KvellTestLocations.one('Kvell_Special_Day__c', mapleId);
        System.runAs(admin()) {
            Map<String, Object> result = send(mapleId, new List<Object>{ step('delete', 'Kvell_Special_Day__c', day, new Map<String, Object>()) });
            Assert.areEqual(true, result.get('ok'), String.valueOf(result));
            result = KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => result.get('entryId'), 'location' => mapleId }));
            Assert.areEqual(true, result.get('ok'), String.valueOf(result));
        }
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Special_Day__c WHERE Center__c = :mapleId]);
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Special_Day_Room__c WHERE Special_Day__r.Center__c = :mapleId]);
    }

    // ACCESS-40 ACCESS-20
    @IsTest
    static void anAdminMayChangeAndRemoveWhatAnotherMadeWithNoViewAllOrModifyAll() {
        Id birchId = birch();
        System.runAs(admin()) {
            for (String o : new List<String>{ 'Kvell_Special_Day__c', 'Kvell_Message_Template__c', 'Kvell_Program_Day__c' }) {
                Map<String, Object> result = send(birchId, new List<Object>{ step('delete', o, KvellTestLocations.one(o, birchId), new Map<String, Object>()) });
                Assert.areEqual(true, result.get('ok'), o + ' ' + result);
            }
            Assert.isFalse(Schema.SObjectType.Kvell_Change__c.isUpdateable());
            Assert.isFalse(Schema.SObjectType.Kvell_Change__c.isDeletable());
        }
    }

    // ---------- history, words, clock and messages ----------

    // HIST-23
    @IsTest
    static void theHistoryAndWhatIsNewAreTheLocationsOwn() {
        Id mapleId = maple();
        Id birchId = birch();
        insert new List<Kvell_Change__c>{
            new Kvell_Change__c(Center__c = mapleId, Label__c = 'At Maple', Area__c = 'Setup', Action__c = 'Changed'),
            new Kvell_Change__c(Center__c = birchId, Label__c = 'At Birch', Area__c = 'Setup', Action__c = 'Changed')
        };
        String since = JSON.serialize(Datetime.now().addMinutes(-1)).replace('"', '');
        System.runAs(admin()) {
            Assert.areEqual('At Maple', onlyLabel(KvellController.changesSince(since, mapleId)));
            Assert.areEqual('At Birch', onlyLabel(KvellController.changesSince(since, birchId)));
            String today = Datetime.now().format('yyyy-MM-dd', 'America/Los_Angeles');
            Assert.areEqual('At Maple', onlyLabel(KvellController.loadHistory(today, null, mapleId)));
            try {
                KvellController.loadHistory(today, null, 'nowhere');
                Assert.fail('a location that can\'t be opened');
            } catch (AuraHandledException e) {
                Assert.isTrue(e.getMessage().startsWith('That location isn\'t available. Please reload the page.'), e.getMessage());
            }
        }
    }

    private static String onlyLabel(Map<String, Object> answer) {
        List<Map<String, Object>> entries = (List<Map<String, Object>>) answer.get('entries');
        Assert.areEqual(1, entries.size());
        return (String) entries[0].get('label');
    }

    // HIST-23 D48
    @IsTest
    static void aRefusalUsesTheLocationsOwnWordsAndClock() {
        Id mapleId = maple();
        Id birchId = birch();
        update new Kvell_Center__c(Id = mapleId, Words__c = '{"cover":"fill-in","location":"campus"}');
        Map<String, Object> maples;
        Map<String, Object> birches;
        Map<String, Object> crossing;
        Map<String, Object> stale = step('update', 'Kvell_Room__c', KvellTestLocations.one('Kvell_Room__c', mapleId), new Map<String, Object>{ 'Child_Count__c' => 9 });
        Map<String, Object> late = change(mapleId, new List<Object>{ stale });
        late.put('seen', '2020-01-06T15:00:00.000Z');
        Map<String, Object> changed;
        System.runAs(admin()) {
            Map<String, Object> asRecord = create('Kvell_Cover__c', new Map<String, Object>());
            maples = send(mapleId, new List<Object>{ asRecord });
            birches = send(birchId, new List<Object>{ asRecord });
            crossing = send(mapleId, new List<Object>{ step('delete', 'Kvell_Cover__c', KvellTestLocations.one('Kvell_Cover__c', birchId), new Map<String, Object>()) });
            changed = KvellController.applyChange(JSON.serialize(late));
        }
        Assert.isTrue(((String) maples.get('message')).startsWith('To change a fill-in, remove it'), String.valueOf(maples));
        Assert.isTrue(((String) birches.get('message')).startsWith('To change a cover, remove it'), String.valueOf(birches));
        Assert.areEqual('That belongs to another campus. Nothing was saved.', crossing.get('message'));
        String clock = [SELECT LastModifiedDate FROM Kvell_Room__c WHERE Id = :KvellTestLocations.one('Kvell_Room__c', mapleId)].LastModifiedDate.format('h:mm a', 'America/Los_Angeles');
        Assert.isTrue(((String) changed.get('message')).contains(clock), changed + ' ' + clock);
    }

    // MSG-51
    @IsTest
    static void messagesGoFromOneLocationAndKeepItsHistory() {
        Id mapleId = maple();
        Id birchId = birch();
        Id mine = KvellTestLocations.one('Kvell_Message__c', mapleId);
        Id theirs = KvellTestLocations.one('Kvell_Message__c', birchId);
        System.runAs(admin()) {
            try {
                KvellController.sendMessages(new List<Id>{ mine, theirs }, 'Sent 2 messages');
                Assert.fail('two locations at once');
            } catch (AuraHandledException e) {
                Assert.areEqual('Those messages are from more than one location, so nothing was sent.', e.getMessage());
            }
            Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Message__c WHERE Status__c = 'Draft']);
            KvellController.sendMessages(new List<Id>{ mine }, 'Sent 1 message');
        }
        Assert.areEqual(mapleId, [SELECT Center__c FROM Kvell_Change__c].Center__c);
    }

    // ---------- the connector ----------

    private static Map<String, Object> read(Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/kvell/v1/center';
        req.params.putAll(params);
        req.params.putAll(new Map<String, String>{ 'from' => '2026-12-07', 'to' => '2026-12-08' });
        return KvellApi.handleGet(req);
    }

    private static Map<String, Object> act(Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/kvell/v1/act';
        req.requestBody = Blob.valueOf(JSON.serialize(body));
        return KvellApi.handlePost(req);
    }

    // API-26
    @IsTest
    static void theConnectorNamesALocationOrIsToldWhichThereAre() {
        Id mapleId = maple();
        Id birchId = birch();
        String which = 'The locations are: Birch Example, Maple Example. Nothing was done.';
        Map<String, Object> absence = create('Kvell_Absence__c', new Map<String, Object>{ 'Teacher__c' => KvellTestLocations.one('Kvell_Teacher__c', mapleId), 'Date__c' => '2026-12-10' });
        System.runAs(admin()) {
            Assert.areEqual('Which location? ' + which, read(new Map<String, String>()).get('message'));
            Assert.areEqual('No location is called "Oak" in Kvell. ' + which, read(new Map<String, String>{ 'location' => 'Oak' }).get('message'));
            Assert.areEqual(mapleId, read(new Map<String, String>{ 'location' => ' maple  example ' }).get('location'));
            Assert.areEqual(birchId, read(new Map<String, String>{ 'location' => birchId }).get('location'));
            Assert.areEqual('Which location? ' + which,
                act(new Map<String, Object>{ 'action' => 'change', 'change' => change(null, new List<Object>{ absence }) }).get('message'));
            Assert.areEqual('Which location? ' + which,
                act(new Map<String, Object>{ 'action' => 'send', 'ids' => new List<Object>{ KvellTestLocations.one('Kvell_Message__c', mapleId) } }).get('message'));
            Assert.areEqual(ELSEWHERE, act(new Map<String, Object>{ 'action' => 'change', 'location' => 'Birch Example', 'change' => change(null, new List<Object>{ absence }) }).get('message'));
            Assert.areEqual('refused', act(new Map<String, Object>{ 'action' => 'send', 'location' => birchId, 'ids' => new List<Object>{ KvellTestLocations.one('Kvell_Message__c', mapleId) } }).get('kind'));
            Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Absence__c]);
            Assert.areEqual(true, act(new Map<String, Object>{ 'action' => 'change', 'location' => 'Maple Example', 'change' => change(null, new List<Object>{ absence }) }).get('ok'));
            Assert.areEqual('ask', act(new Map<String, Object>{ 'action' => 'send', 'location' => 'Maple Example', 'ids' => new List<Object>{ KvellTestLocations.one('Kvell_Message__c', mapleId) } }).get('kind'));
        }
        update new Kvell_Center__c(Id = mapleId, Name = 'Birch Example');
        System.runAs(admin()) {
            Assert.isTrue(((String) read(new Map<String, String>{ 'location' => 'Birch Example' }).get('message')).startsWith('More than one location is called'));
        }
    }

    // ---------- the email and the form ----------

    /** Forwarded to this Kvell address (the envelope's To), from the forwarder's own address (ACCESS-50). */
    private static Messaging.InboundEmailResult forwardTo(User forwarder, String to, String text) {
        Messaging.InboundEmail e = new Messaging.InboundEmail();
        e.fromAddress = 'kvell.locations@example.invalid';
        e.plainTextBody = text;
        Messaging.InboundEnvelope envelope = new Messaging.InboundEnvelope();
        envelope.fromAddress = e.fromAddress;
        envelope.toAddress = to;
        Messaging.InboundEmailResult result;
        System.runAs(forwarder) {
            result = new KvellRequestEmail().handleInboundEmail(e, envelope);
        }
        return result;
    }

    // LEAVE-76 ACCESS-50
    @IsTest
    static void aForwardedEmailBeforeThereIsACenterIsDroppedAndLogged() {
        removeEverything();
        Messaging.InboundEmailResult result = forwardTo(admin(), 'kvell.madeup@example.invalid', 'Ana is out');
        Assert.isTrue(result.success, 'dropped, not bounced');
        Assert.isNull(result.message, 'nothing said to the sender');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Request__c]);
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Support_Log__c WHERE Where__c = 'Kvell email address']);
    }

    // LEAVE-76 ACCESS-50 D128
    @IsTest
    static void aForwardedEmailGoesToTheLocationWhoseAddressItCameToWhateverItSays() {
        Id mapleId = maple();
        Id birchId = birch();
        update new List<Kvell_Center__c>{
            new Kvell_Center__c(Id = mapleId, Kvell_Email__c = 'maple.madeup@example.invalid'),
            new Kvell_Center__c(Id = birchId, Kvell_Email__c = 'birch.madeup@example.invalid')
        };
        insert new Kvell_Teacher__c(Center__c = mapleId, Name = 'Max Sample', Role__c = 'Float', Active__c = true, Email__c = 'max@example.invalid');
        User forwarder = admin();
        // A teacher only Maple has, sent to Birch's address: Birch's, never guessed from the text.
        Assert.isTrue(forwardTo(forwarder, 'birch.madeup@example.invalid', 'From: Max <MAX@example.invalid>\nOut sick').success);
        Assert.areEqual(birchId, [SELECT Center__c FROM Kvell_Request__c WHERE Source__c = 'Email'].Center__c);
        Assert.isTrue(forwardTo(forwarder, 'MAPLE.madeup@example.invalid ', 'Someone is out').success, 'the address without case');
        List<Kvell_Request__c> taken = [SELECT Center__c FROM Kvell_Request__c WHERE Source__c = 'Email' ORDER BY CreatedDate, Id];
        Assert.areEqual(2, taken.size());
        Assert.areEqual(new Set<Id>{ birchId, mapleId }, new Set<Id>{ taken[0].Center__c, taken[1].Center__c }, 'one at each address\'s location');
        // Two locations given the same address: neither is guessed.
        update new Kvell_Center__c(Id = birchId, Kvell_Email__c = 'maple.madeup@example.invalid');
        Assert.isNull(forwardTo(forwarder, 'maple.madeup@example.invalid', 'Ana is out').message, 'dropped, unanswered');
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Request__c WHERE Source__c = 'Email']);
        for (Kvell_Request__c r : [SELECT Teacher__c FROM Kvell_Request__c WHERE Source__c = 'Email']) Assert.isNull(r.Teacher__c, 'still guesses no teacher (D66)');
    }

    /** FORM-25: the form asked by the link for this location, its key made up here; none named, no key at all. */
    private static String ask(String location) {
        return KvellTimeOffForm.send('ana@example.invalid', 'sick', String.valueOf(KvellTestLocations.openDay()), '', true, null, null, '', '', 9000, keyFor(location)).outcome;
    }

    /** FORM-25: the made-up key of the link kept for this location (whatever it names), kept now if it isn't yet. */
    private static String keyFor(String location) {
        if (String.isBlank(location)) return location;
        String key = 'madeUpFormKeyForTests_' + location.replaceAll('[^A-Za-z0-9]', '');
        if (Kvell_Form_Link__c.getInstance(location) == null) insert new Kvell_Form_Link__c(Name = location, Location__c = location, Key__c = key);
        return key;
    }

    // FORM-22 FORM-6
    @IsTest
    static void theFormsLinkSaysWhichLocationAndABadOneSaysNothing() {
        Id mapleId = maple();
        Id theirAna = KvellTestLocations.one('Kvell_Teacher__c', mapleId);
        System.runAs(admin()) {
            Assert.areEqual('closed', ask('nonsense'));
            Assert.areEqual('closed', ask(theirAna), 'an Id, but not a location\'s');
            Assert.areEqual('sent', ask(mapleId));
        }
        Kvell_Request__c r = [SELECT Center__c, Teacher__c FROM Kvell_Request__c WHERE Source__c = 'Form'];
        Assert.areEqual(mapleId, r.Center__c);
        Assert.areEqual(theirAna, r.Teacher__c, 'matched inside the location, though the address is in both');
    }

    // FORM-24 FORM-22
    @IsTest
    static void aLocationThatTurnedTheFormOffTakesNothingByItsLinkUntilTurnedOnAgain() {
        Id mapleId = maple();
        update new Kvell_Center__c(Id = mapleId, Form_Off__c = true);
        System.runAs(admin()) {
            Assert.areEqual('closed', ask(mapleId), 'turned off: as a form not turned on');
        }
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Request__c WHERE Center__c = :mapleId AND Source__c = 'Form'], 'no form request saved');
        update new Kvell_Center__c(Id = mapleId, Form_Off__c = false);
        System.runAs(admin()) {
            Assert.areEqual('sent', ask(mapleId), 'on again, taken');
        }
    }

    // FORM-22 FORM-25
    @IsTest
    static void aLinkWithoutALocationsKeyReachesNone() {
        Id birchId = birch();
        System.runAs(admin()) {
            Assert.areEqual('closed', ask(null), 'no longer the first location: a link needs its location\'s key');
            Assert.areEqual('closed', ask(''));
        }
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Request__c WHERE Source__c = 'Form']);
        Assert.areEqual('sent', ask(birchId));
        removeEverything();
        Assert.areEqual('closed', ask(birchId), 'its location gone, its link reaches nothing');
    }

    // FORM-22 FORM-9 FORM-10
    @IsTest
    static void theFormsDailyLimitsAreEachLocationsOwn() {
        Id mapleId = maple();
        Id birchId = birch();
        List<Kvell_Request__c> many = new List<Kvell_Request__c>();
        for (Integer i = 0; i < KvellTimeOffForm.PER_CENTER_PER_DAY; i++) many.add(new Kvell_Request__c(Center__c = mapleId, Source__c = 'Form', Status__c = 'New', From__c = 'ana@example.invalid'));
        insert many;
        System.runAs(admin()) {
            Assert.areEqual('full', ask(mapleId));
            Assert.areEqual('sent', ask(birchId));
        }
    }
}
