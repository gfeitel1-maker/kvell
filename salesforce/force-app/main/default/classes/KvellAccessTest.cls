/**
 * Tests for who may open a location (ACCESS-42 to ACCESS-47): real, separate people, each with Kvell's
 * own permission sets and nothing else, so what Salesforce lets them reach is what these prove. Two
 * locations, each kept to the people chosen, owned by neither director. Every person and record is
 * invented. The comment above each test names the protocol statements it proves.
 *
 * They need Salesforce to keep locations private already: a deploy that turns that on runs its tests
 * before it takes hold, so `walls` says so first (salesforce/skills/private-locations).
 */
@IsTest
private class KvellAccessTest {
    private static final Date MONDAY = KvellTestLocations.MONDAY;
    private static final String GONE = 'That location isn\'t available. Please reload the page.';

    private static User person(String name, List<String> sets) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = name.left(8).toLowerCase(), Email = 'kvell.' + name.toLowerCase() + '@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = name,
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.access.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        insert u;
        for (PermissionSet s : [SELECT Id FROM PermissionSet WHERE Name IN :sets]) insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = s.Id);
        return u;
    }

    @TestSetup
    static void twoLocationsAndFourPeople() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            person('Dana', new List<String>{ 'Kvell_Admin' }); // Maple's director
            person('Blake', new List<String>{ 'Kvell_Admin' }); // Birch's
            person('Sam', new List<String>{ 'Kvell_Admin' }); // chosen nowhere
            person('Oakley', new List<String>{ 'Kvell_Admin', 'Kvell_Access_Manager' });
            person('Nobody', new List<String>());
        }
        Id mapleId = KvellTestLocations.forPeopleChosen('Maple Example', 'America/Los_Angeles');
        Id birchId = KvellTestLocations.forPeopleChosen('Birch Example', 'America/New_York');
        update new Kvell_Center__c(Id = mapleId, Only_People_Chosen__c = true);
        KvellTestLocations.fill(mapleId);
        KvellTestLocations.fill(birchId);
    }

    private static Map<String, User> known = new Map<String, User>(); // asked of Salesforce once a test, which allows 100 queries in all

    private static User who(String first) {
        if (!known.containsKey(first)) known.put(first, [SELECT Id, Email FROM User WHERE FirstName = :first AND LastName = 'Example' AND Username LIKE 'kvell.access.%']);
        return known.get(first);
    }

    private static Id maple() {
        return [SELECT Id FROM Kvell_Center__c WHERE Name = 'Maple Example'].Id;
    }

    private static Id birch() {
        return [SELECT Id FROM Kvell_Center__c WHERE Name = 'Birch Example'].Id;
    }

    /** Dana is chosen at Maple and Blake at Birch, by the access manager; Salesforce must be keeping locations private. */
    private static void walls() {
        isPrivate();
        choose('Dana', maple());
        choose('Blake', birch());
    }

    private static void isPrivate() {
        User stranger = who('Sam');
        System.runAs(stranger) {
            Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Center__c WITH USER_MODE],
                'Salesforce doesn\'t keep locations private here yet: deploy salesforce/skills/private-locations, step 2, first');
        }
    }

    private static void choose(String first, Id location) {
        User dana = who(first);
        Map<String, Object> result = sent(who('Oakley'), location, new Map<String, Object>{ 'add' => dana.Id });
        Assert.areEqual(true, result.get('ok'), String.valueOf(result));
    }

    private static String fresh() {
        return JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '');
    }

    private static Map<String, Object> change(Id location, List<Object> steps) {
        return change(location, steps, fresh());
    }

    private static Map<String, Object> change(Id location, List<Object> steps, Object seen) {
        return KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'label' => 'A change', 'area' => 'Setup', 'action' => 'Changed', 'seen' => seen, 'location' => location, 'steps' => steps }));
    }

    private static Map<String, Object> step(String op, String o, Id id, Map<String, Object> fields) {
        return new Map<String, Object>{ 'op' => op, 'o' => o, 'id' => id, 'name' => 'It', 'fields' => fields };
    }

    /** Who can open a location, changed as this person. */
    private static Map<String, Object> sent(User whom, Id location, Map<String, Object> what) {
        Map<String, Object> s = step('whoOpens', 'Kvell_Center__c', location, null);
        s.putAll(what);
        Map<String, Object> result;
        System.runAs(whom) {
            result = change(location, new List<Object>{ s });
        }
        return result;
    }

    private static String refusal(Map<String, Object> result) {
        Assert.areEqual(false, result.get('ok'), String.valueOf(result));
        return (String) result.get('message');
    }

    // ---------- the wall ----------

    // ACCESS-42 DATA-39
    @IsTest
    static void aDirectorLoadsTheirLocationAndNothingOfTheOtherNotEvenItsName() {
        walls();
        Test.startTest();
        Id mapleId = maple();
        Id birchId = birch();
        System.runAs(who('Blake')) {
            Map<String, Object> asked = KvellController.loadCenter(MONDAY, MONDAY.addDays(6), mapleId, null);
            Assert.areEqual(birchId, asked.get('location'), 'theirs, never the one asked for');
            Assert.areEqual(1, ((List<Object>) asked.get('locations')).size());
            Assert.isFalse(JSON.serialize(asked).contains('Maple'));
            Map<String, List<SObject>> records = (Map<String, List<SObject>>) asked.get('records');
            for (String key : records.keySet()) {
                Assert.areEqual(1, records.get(key).size(), key + ' of their location only');
                Assert.areEqual(birchId, KvellLocations.of(new Set<Id>{ records.get(key)[0].Id }).values()[0], key);
            }
            // And so in Salesforce's own lists and reports: one of each kind, never two.
            for (String o : KvellTestLocations.KINDS) Assert.areEqual(1, Database.countQuery('SELECT COUNT() FROM ' + o + ' WITH USER_MODE'), o);
        }
        System.runAs(who('Sam')) {
            for (String o : KvellTestLocations.KINDS) Assert.areEqual(0, Database.countQuery('SELECT COUNT() FROM ' + o + ' WITH USER_MODE'), o);
        }
    }

    // ACCESS-42 HIST-21 HIST-22
    @IsTest
    static void aDirectorChangesNothingAtTheOtherWhicheverWayTheyAsk() {
        trying('update');
    }

    // ACCESS-42 HIST-21 HIST-22
    @IsTest
    static void aDirectorDeletesNothingAtTheOtherWhicheverWayTheyAsk() {
        trying('delete');
    }

    private static void trying(String op) {
        walls();
        Id mapleId = maple();
        Id birchId = birch();
        Map<String, Id> theirs = new Map<String, Id>();
        for (String o : KvellTestLocations.KINDS) theirs.put(o, KvellTestLocations.one(o, mapleId));
        Test.startTest();
        System.runAs(who('Blake')) {
            for (String o : theirs.keySet()) {
                List<Object> steps = new List<Object>{ step(op, o, theirs.get(o), new Map<String, Object>()) };
                if (o == 'Kvell_Room__c') Assert.areEqual(GONE + ' Nothing was saved.', refusal(change(mapleId, steps)));
                Assert.areEqual('That belongs to another location. Nothing was saved.', refusal(change(birchId, steps)), o);
                // Past Kvell altogether, Salesforce refuses too.
                String past = null;
                try {
                    if (op == 'delete') Database.delete(theirs.get(o), AccessLevel.USER_MODE);
                    else Database.update(theirs.get(o).getSObjectType().newSObject(theirs.get(o)), AccessLevel.USER_MODE);
                } catch (Exception e) {
                    past = e.getMessage();
                }
                Assert.isNotNull(past, o);
            }
            Map<String, Object> cover = new Map<String, Object>{ 'op' => 'cover', 'teacherId' => theirs.get('Kvell_Teacher__c'), 'roomId' => theirs.get('Kvell_Room__c'), 'date' => '2026-12-08', 'start' => '09:00', 'end' => '10:00' };
            Assert.areEqual(GONE + ' Nothing was saved.', refusal(change(mapleId, new List<Object>{ cover })));
            Assert.areEqual('That belongs to another location. Nothing was saved.', refusal(change(birchId, new List<Object>{ cover })));
        }
        Test.stopTest();
        for (String o : theirs.keySet()) Assert.areEqual(theirs.get(o), KvellTestLocations.one(o, mapleId), o);
    }

    // ACCESS-42 MSG-52 HIST-12 HIST-11
    @IsTest
    static void aDirectorNeitherMessagesTheOtherNorSeesItsHistory() {
        walls();
        Id mapleId = maple();
        Id theirs = KvellTestLocations.one('Kvell_Message__c', mapleId);
        Id mine = KvellTestLocations.one('Kvell_Message__c', birch());
        insert new Kvell_Change__c(Center__c = mapleId, Label__c = 'At Maple', Area__c = 'Setup', Action__c = 'Changed');
        String today = Datetime.now().format('yyyy-MM-dd', 'America/Los_Angeles');
        String since = JSON.serialize(Datetime.now().addMinutes(-5)).replace('"', '');
        System.runAs(who('Blake')) {
            for (List<Id> ids : new List<List<Id>>{ new List<Id>{ theirs }, new List<Id>{ theirs, mine } }) {
                try {
                    KvellController.sendMessages(ids, 'Sent');
                    Assert.fail('sent');
                } catch (AuraHandledException e) {
                    Assert.areEqual('Nothing was sent: some of those messages are no longer available. Please reload the page.', e.getMessage());
                }
            }
            try {
                KvellController.loadHistory(today, null, mapleId);
                Assert.fail('its history');
            } catch (AuraHandledException e) {
                Assert.areEqual(GONE, e.getMessage());
            }
            Assert.areEqual(0, ((List<Object>) KvellController.changesSince(since, mapleId).get('entries')).size());
        }
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Message__c WHERE Status__c != 'Draft']);
    }

    // ACCESS-42 HIST-8 HIST-23
    @IsTest
    static void whoCanNoLongerOpenALocationCanNotUndoTheirOwnChangeThere() {
        walls();
        Id mapleId = maple();
        Id room = KvellTestLocations.one('Kvell_Room__c', mapleId);
        User dana = who('Dana');
        Map<String, Object> made;
        System.runAs(dana) {
            made = change(mapleId, new List<Object>{ step('update', 'Kvell_Room__c', room, new Map<String, Object>{ 'Child_Count__c' => 11 }) });
        }
        Assert.areEqual(true, made.get('ok'), 'someone chosen saves there: ' + made);
        Assert.areEqual(true, sent(who('Oakley'), mapleId, new Map<String, Object>{ 'remove' => dana.Id }).get('ok'));
        System.runAs(dana) {
            String said = refusal(KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => made.get('entryId'), 'location' => mapleId })));
            Assert.areEqual(GONE + ' Nothing was undone.', said);
        }
        Assert.areEqual(11, [SELECT Child_Count__c FROM Kvell_Room__c WHERE Id = :room].Child_Count__c);
    }

    // ACCESS-45 ACCESS-42
    @IsTest
    static void anAccessManagerOpensAndChangesEveryLocation() {
        walls();
        Id mapleId = maple();
        Id room = KvellTestLocations.one('Kvell_Room__c', mapleId);
        System.runAs(who('Oakley')) {
            Map<String, Object> loaded = KvellController.loadCenter(MONDAY, MONDAY.addDays(6), mapleId, null);
            Assert.areEqual(mapleId, loaded.get('location'));
            Assert.areEqual(2, ((List<Object>) loaded.get('locations')).size());
            Assert.areEqual(1, ((Map<String, List<SObject>>) loaded.get('records')).get('absences').size());
            Assert.areEqual(true, change(mapleId, new List<Object>{ step('update', 'Kvell_Room__c', room, new Map<String, Object>{ 'Child_Count__c' => 11 }) }).get('ok'));
        }
        Assert.areEqual(11, [SELECT Child_Count__c FROM Kvell_Room__c WHERE Id = :room].Child_Count__c);
    }

    // ACCESS-45
    @IsTest
    static void noLocationIsDeletedAsAPlainRecordNotEvenByAnAccessManager() {
        walls();
        Id emptyId = KvellTestLocations.forPeopleChosen('Cedar Example', 'America/New_York');
        System.runAs(who('Oakley')) {
            Assert.areEqual('A location is removed in Setup, on its own. Nothing was saved.', refusal(change(emptyId, new List<Object>{ step('delete', 'Kvell_Center__c', emptyId, null) })));
        }
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Center__c WHERE Id = :emptyId]);
    }

    // ACCESS-48 DATA-41
    @IsTest
    static void anEmptyLocationIsRemovedByAnyAdminWhoCanOpenIt() {
        walls();
        Id birchId = birch();
        Id cedarId = KvellTestLocations.forPeopleChosen('Cedar Example', 'America/New_York');
        update new Kvell_Center__c(Id = cedarId, OwnerId = who('Blake').Id);
        Kvell_Age_Group__c toddlers = new Kvell_Age_Group__c(Center__c = cedarId, Name = 'Toddlers', Children_Per_Teacher__c = 4);
        insert toddlers;
        Kvell_Program__c gym = new Kvell_Program__c(Center__c = cedarId, Name = 'Gym', Active__c = true, Place__c = 'Gym', Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0), Age_Group__c = toddlers.Id, Child_Count__c = 8);
        insert gym;
        insert new Kvell_Program_Day__c(Center__c = cedarId, Program__c = gym.Id, Date__c = MONDAY);
        Map<String, Object> removal = new Map<String, Object>{ 'op' => 'removeLocation', 'o' => 'Kvell_Center__c', 'id' => cedarId, 'name' => 'Cedar Example' };
        insert new Kvell_Center__Share(ParentId = cedarId, UserOrGroupId = who('Sam').Id, AccessLevel = 'Read');
        System.runAs(who('Sam')) {
            insert bare('Sam Example');
            Assert.areEqual(KvellAnswers.NO_ACCESS, refusal(change(cedarId, new List<Object>{ removal })), 'theirs only to read');
        }
        Kvell_Change__c since = new Kvell_Change__c(Center__c = cedarId, Label__c = 'Added Toddlers', Area__c = 'Setup', Action__c = 'Added');
        insert since;
        Test.setCreatedDate(since.Id, Datetime.now().addMinutes(5)); // after `seen`, as Cedar's own record isn't
        System.runAs(who('Blake')) {
            Map<String, Object> late = change(cedarId, new List<Object>{ removal });
            Assert.areEqual('changed', late.get('kind'), String.valueOf(late));
        }
        delete since;
        Integer elsewhere = [SELECT COUNT() FROM Kvell_Age_Group__c WHERE Center__c != :cedarId];
        System.runAs(who('Dana')) {
            Assert.areEqual(GONE + ' Nothing was saved.', refusal(change(cedarId, new List<Object>{ removal })), 'not theirs to open');
        }
        System.runAs(who('Blake')) {
            Assert.areEqual('That belongs to another location. Nothing was saved.', refusal(change(birchId, new List<Object>{ removal })));
            Assert.areEqual('A location is removed on its own. Nothing was saved.', refusal(change(cedarId, new List<Object>{ removal, removal })));
            Assert.isTrue(refusal(change(birchId, new List<Object>{ new Map<String, Object>{ 'op' => 'removeLocation', 'o' => 'Kvell_Center__c', 'id' => birchId, 'name' => 'Birch Example' } }))
                .startsWith('This location still has teachers, rooms or time-off requests'));
        }
        Kvell_Request__c asked = new Kvell_Request__c(Center__c = cedarId, Source__c = 'Paste', Status__c = 'New', Text__c = 'Out tomorrow');
        insert asked;
        System.runAs(who('Blake')) {
            Assert.isTrue(refusal(change(cedarId, new List<Object>{ removal })).startsWith('This location still has teachers, rooms or time-off requests'), 'a request alone');
        }
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Program_Day__c WHERE Center__c = :cedarId], 'a refusal puts everything back');
        delete asked;
        Test.startTest(); // its own count of queries
        System.runAs(who('Blake')) {
            Assert.isFalse(Schema.SObjectType.Kvell_Center__c.isDeletable(), 'only through the door');
            Map<String, Object> result = change(cedarId, new List<Object>{ removal });
            Assert.areEqual(true, result.get('ok'), String.valueOf(result));
        }
        Test.stopTest();
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Center__c WHERE Id = :cedarId]);
        Assert.areEqual(elsewhere, [SELECT COUNT() FROM Kvell_Age_Group__c], 'nothing anywhere else went');
        Assert.isFalse([SELECT Id FROM Kvell_Center__c WHERE Id = :birchId].isEmpty());
    }

    // ACCESS-48
    @IsTest
    static void theOnlyLocationAnAdminCanOpenIsNeverRemoved() {
        walls();
        Id birchId = birch();
        System.runAs(who('Blake')) {
            Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Center__c WITH USER_MODE]);
            Assert.areEqual('You can\'t remove your only location.', refusal(change(birchId, new List<Object>{
                new Map<String, Object>{ 'op' => 'removeLocation', 'o' => 'Kvell_Center__c', 'id' => birchId, 'name' => 'Birch Example' }
            })));
        }
    }

    // ACCESS-44
    @IsTest
    static void theFirstLocationIsEveryAdminsAndOneAddedIsItsAddersUntilOthersAreChosen() {
        walls();
        Id birchId = birch();
        Map<String, Object> added;
        System.runAs(who('Blake')) {
            added = change(birchId, new List<Object>{ new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Center__c', 'ref' => 'r0', 'name' => 'Cedar', 'fields' => new Map<String, Object>{
                'Name' => 'Cedar Example', 'Open_Time__c' => '07:00', 'Close_Time__c' => '18:00', 'Open_Weekdays__c' => 'Monday', 'Time_Zone__c' => 'America/Chicago'
            } } });
            Assert.areEqual(true, added.get('ok'), String.valueOf(added));
            Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Center__c WITH USER_MODE], 'theirs to open, being its owner');
        }
        Kvell_Center__c cedar = [SELECT OwnerId, Only_People_Chosen__c FROM Kvell_Center__c WHERE Name = 'Cedar Example'];
        Assert.areEqual(who('Blake').Id, cedar.OwnerId);
        Assert.isTrue(cedar.Only_People_Chosen__c);
        System.runAs(who('Dana')) {
            Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Center__c WITH USER_MODE]);
        }
    }

    // ACCESS-44
    @IsTest
    static void theFirstLocationThereIsStartsEveryAdmins() {
        isPrivate();
        for (String o : new List<String>{ 'Kvell_Cover__c', 'Kvell_Usual_Block__c', 'Kvell_Program_Day__c', 'Kvell_Program__c', 'Kvell_Request__c', 'Kvell_Special_Day__c', 'Kvell_Teacher__c', 'Kvell_Room__c', 'Kvell_Center__c' }) delete Database.query('SELECT Id FROM ' + o);
        insert new List<Kvell_Center__c>{ bare('One'), bare('Two') };
        Assert.isFalse([SELECT Only_People_Chosen__c FROM Kvell_Center__c WHERE Name = 'One'].Only_People_Chosen__c);
        Assert.isTrue([SELECT Only_People_Chosen__c FROM Kvell_Center__c WHERE Name = 'Two'].Only_People_Chosen__c);
        System.runAs(who('Sam')) {
            Assert.areEqual('One', [SELECT Name FROM Kvell_Center__c WITH USER_MODE].Name);
        }
    }

    // ACCESS-44
    @IsTest
    static void aLocationRestoredFromTheRecycleBinIsSharedAgainOnlyIfItIsEveryAdmins() {
        isPrivate();
        Kvell_Center__c open = bare('Open Example');
        Kvell_Center__c limited = bare('Limited Example');
        insert new List<Kvell_Center__c>{ open, limited };
        update new Kvell_Center__c(Id = open.Id, Only_People_Chosen__c = false);
        Assert.areEqual(1, everyoneShares(open.Id));
        // Salesforce brings back what was shared as it was deleted; Kvell's own share is there even when that wasn't.
        delete [SELECT Id FROM Kvell_Center__Share WHERE ParentId = :open.Id AND RowCause = 'Every_Kvell_Admin__c'];
        Assert.areEqual(0, everyoneShares(open.Id));
        delete new List<Kvell_Center__c>{ open, limited };
        undelete new List<Kvell_Center__c>{ open, limited };
        Assert.areEqual(1, everyoneShares(open.Id));
        Assert.areEqual(0, everyoneShares(limited.Id));
        System.runAs(who('Sam')) {
            Assert.areEqual('Open Example', [SELECT Name FROM Kvell_Center__c WITH USER_MODE].Name);
        }
    }

    private static Kvell_Center__c bare(String name) {
        return new Kvell_Center__c(Name = name, Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0), Open_Weekdays__c = 'Monday', Time_Zone__c = 'America/New_York');
    }

    // ---------- who may say ----------

    // ACCESS-43
    @IsTest
    static void onlyAnAccessManagerChangesWhoCanOpenALocation() {
        walls();
        Id mapleId = maple();
        String no = 'Only a Kvell access manager can change who can open this location. Nothing was saved.';
        Id dana = who('Dana').Id;
        Integer before = shares(mapleId);
        Assert.areEqual(no, refusal(sent(who('Dana'), mapleId, new Map<String, Object>{ 'everyone' => true })));
        Assert.areEqual(no, refusal(sent(who('Dana'), mapleId, new Map<String, Object>{ 'add' => who('Sam').Id })));
        Assert.areEqual(no, refusal(sent(who('Dana'), mapleId, new Map<String, Object>{ 'remove' => dana })));
        // Someone who can't open it hears only what is said of one that isn't there.
        Assert.areEqual(GONE + ' Nothing was saved.', refusal(sent(who('Blake'), mapleId, new Map<String, Object>{ 'add' => who('Blake').Id })));
        // Nor by setting it as a plain field, or making one so.
        System.runAs(who('Dana')) {
            for (Map<String, Object> fields : new List<Map<String, Object>>{ new Map<String, Object>{ 'Only_People_Chosen__c' => false }, new Map<String, Object>{ 'ownerid' => who('Sam').Id } }) {
                Assert.areEqual('Who can open this location is changed in Setup. Nothing was saved.', refusal(change(mapleId, new List<Object>{ step('update', 'Kvell_Center__c', mapleId, fields) })));
            }
            Assert.isFalse(Schema.SObjectType.Kvell_Center__c.fields.Only_People_Chosen__c.isUpdateable(), 'nor past Kvell');
        }
        Assert.areEqual(before, shares(mapleId));
        Assert.isTrue([SELECT Only_People_Chosen__c FROM Kvell_Center__c WHERE Id = :mapleId].Only_People_Chosen__c);
    }

    // ACCESS-43 HIST-21
    @IsTest
    static void aChangeAtOneLocationNeverReachesAnother() {
        walls();
        Map<String, Object> s = step('whoOpens', 'Kvell_Center__c', maple(), null);
        s.put('add', who('Blake').Id);
        Integer before = shares(maple());
        System.runAs(who('Oakley')) {
            Assert.areEqual('That belongs to another location. Nothing was saved.', refusal(change(birch(), new List<Object>{ s })));
        }
        Assert.areEqual(before, shares(maple()));
    }

    private static Integer shares(Id location) {
        return [SELECT COUNT() FROM Kvell_Center__Share WHERE ParentId = :location];
    }

    // ACCESS-43
    @IsTest
    static void onlyAnActiveKvellAdminCanBeChosen() {
        walls();
        Id mapleId = maple();
        User sam = who('Sam');
        System.runAs(new User(Id = UserInfo.getUserId())) {
            update new User(Id = sam.Id, IsActive = false);
        }
        Integer before = shares(mapleId);
        String no = 'That person isn\'t a Kvell admin. Nothing was saved.';
        Id everyone = [SELECT Id FROM Group WHERE Type = 'Organization' LIMIT 1].Id;
        for (Object wrong : new List<Object>{ who('Nobody').Id, sam.Id, everyone, mapleId, 'not an id', '005000000000000AAA' }) {
            Assert.areEqual(no, refusal(sent(who('Oakley'), mapleId, new Map<String, Object>{ 'add' => wrong })), String.valueOf(wrong));
        }
        Assert.areEqual(before, shares(mapleId));
    }

    // ACCESS-43
    @IsTest
    static void someoneChosenStaysChosenWhenTheOwnerChangesAndChoosingTwiceIsOnce() {
        walls();
        Id mapleId = maple();
        choose('Dana', mapleId);
        update new Kvell_Center__c(Id = mapleId, OwnerId = who('Sam').Id);
        System.runAs(who('Dana')) {
            Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Center__c WITH USER_MODE]);
        }
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Center__Share WHERE ParentId = :mapleId AND UserOrGroupId = :who('Dana').Id]);
        Assert.areEqual(true, sent(who('Oakley'), mapleId, new Map<String, Object>{ 'remove' => who('Dana').Id }).get('ok'));
        System.runAs(who('Dana')) {
            Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Center__c WITH USER_MODE]);
        }
    }

    // ACCESS-43 HIST-6 HIST-8
    @IsTest
    static void aChangeIsInTheLocationsHistoryAndCanNotBeUndone() {
        walls();
        Id mapleId = maple();
        Map<String, Object> done = sent(who('Oakley'), mapleId, new Map<String, Object>{ 'everyone' => true });
        Assert.areEqual(true, done.get('ok'), String.valueOf(done));
        Assert.isFalse([SELECT Only_People_Chosen__c FROM Kvell_Center__c WHERE Id = :mapleId].Only_People_Chosen__c);
        Kvell_Change__c entry = [SELECT Center__c, Area__c, Records__c FROM Kvell_Change__c WHERE Id = :(Id) done.get('entryId')];
        Assert.areEqual(mapleId, entry.Center__c);
        Assert.areEqual('Setup', entry.Area__c);
        Map<String, Object> touched = (Map<String, Object>) ((List<Object>) JSON.deserializeUntyped(entry.Records__c))[0];
        Assert.areEqual(false, ((Map<String, Object>) touched.get('before')).get('everyone'));
        Assert.areEqual(true, ((Map<String, Object>) touched.get('after')).get('everyone'));
        System.runAs(who('Oakley')) {
            Assert.areEqual('That can\'t be undone here. You can change it in Setup.',
                refusal(KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => entry.Id, 'location' => mapleId }))));
        }
        Assert.isFalse([SELECT Only_People_Chosen__c FROM Kvell_Center__c WHERE Id = :mapleId].Only_People_Chosen__c);
    }

    // ---------- who can open it ----------

    private static Map<String, Map<String, Object>> listed(User whom, Id location) {
        Map<String, Map<String, Object>> byName = new Map<String, Map<String, Object>>();
        System.runAs(whom) {
            Map<String, Object> answer = KvellAccess.whoCanOpen(location);
            Assert.areEqual(whom.Id == who('Oakley').Id, answer.get('canChange'));
            for (Object p : (List<Object>) answer.get('people')) {
                Map<String, Object> one = (Map<String, Object>) p;
                if (String.valueOf(one.get('name')).endsWith(' Example')) byName.put(String.valueOf(one.get('name')).substringBefore(' '), one);
            }
        }
        return byName;
    }

    // ACCESS-46
    @IsTest
    static void anAccessManagerSeesEveryKvellAdminAndWhichOfThemCanOpenIt() {
        walls();
        Test.startTest();
        Map<String, Map<String, Object>> people = listed(who('Oakley'), maple());
        Assert.areEqual(new Set<String>{ 'Dana', 'Blake', 'Sam', 'Oakley' }, people.keySet(), 'Kvell admins only');
        Assert.areEqual('chosen', people.get('Dana').get('how'));
        Assert.areEqual('accessManager', people.get('Oakley').get('how'));
        for (String name : people.keySet()) Assert.areEqual(name == 'Dana' || name == 'Oakley', people.get(name).get('opens'), name);
        update new Kvell_Center__c(Id = maple(), OwnerId = who('Sam').Id);
        people = listed(who('Oakley'), maple());
        Assert.areEqual('owner', people.get('Sam').get('how'));
        Assert.areEqual(true, people.get('Sam').get('opens'));
        // One shared in Salesforce itself is never left out.
        insert new Kvell_Center__Share(ParentId = maple(), UserOrGroupId = who('Blake').Id, AccessLevel = 'Read');
        people = listed(who('Oakley'), maple());
        Assert.areEqual('other', people.get('Blake').get('how'));
        Assert.areEqual(true, people.get('Blake').get('opens'));
        Assert.areEqual(true, sent(who('Oakley'), maple(), new Map<String, Object>{ 'everyone' => true }).get('ok'));
        for (Map<String, Object> p : listed(who('Oakley'), maple()).values()) Assert.areEqual(true, p.get('opens'), String.valueOf(p));
    }

    // ACCESS-46 ACCESS-42
    @IsTest
    static void anyoneElseSeesOnlyWhoCanOpenItAndNothingOfOneTheyCanNot() {
        walls();
        Assert.areEqual(new Set<String>{ 'Dana', 'Oakley' }, listed(who('Dana'), maple()).keySet(), 'never who else there is to choose');
        Id mapleId = maple();
        System.runAs(who('Blake')) {
            for (String asked : new List<String>{ mapleId, 'not a location' }) {
                try {
                    KvellAccess.whoCanOpen(asked);
                    Assert.fail('answered');
                } catch (AuraHandledException e) {
                    Assert.areEqual(GONE, e.getMessage());
                }
            }
        }
    }

    // ACCESS-44 ACCESS-42
    @IsTest
    static void unlimitedItIsEveryAdminsToSaveAtAndLimitedAgainItIsNot() {
        walls();
        Test.startTest(); // its own count of queries
        Id mapleId = maple();
        for (Boolean everyone : new List<Boolean>{ true, true, false, false, true }) {
            Assert.areEqual(true, sent(who('Oakley'), mapleId, new Map<String, Object>{ 'everyone' => everyone }).get('ok'));
            Assert.areEqual(everyone ? 1 : 0, everyoneShares(mapleId), 'one share, never two');
            System.runAs(who('Sam')) {
                Assert.areEqual(everyone ? 1 : 0, [SELECT COUNT() FROM Kvell_Center__c WITH USER_MODE]);
                if (everyone) update as user new Kvell_Room__c(Id = KvellTestLocations.one('Kvell_Room__c', mapleId), Child_Count__c = 9);
            }
        }
        System.runAs(who('Dana')) {
            Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Center__c WITH USER_MODE], 'someone chosen all along');
        }
    }

    // ACCESS-44
    @IsTest
    static void aShareSalesforceRefusesStopsTheSave() {
        walls();
        Id mapleId = maple();
        Kvell_Center__c here = new Kvell_Center__c(Id = birch(), Only_People_Chosen__c = false);
        try {
            KvellAccess.share(new List<Kvell_Center__c>{ here, new Kvell_Center__c(Id = mapleId.to15().left(12) + 'zzz', Only_People_Chosen__c = false) });
            Assert.fail('swallowed');
        } catch (DmlException e) {
            Assert.areEqual(0, everyoneShares(birch()), 'all or nothing');
        }
    }

    private static Integer everyoneShares(Id location) {
        Id inside = [SELECT Id FROM Group WHERE Type = 'Organization'].Id;
        return [SELECT COUNT() FROM Kvell_Center__Share WHERE ParentId = :location AND UserOrGroupId = :inside AND AccessLevel = 'Edit'];
    }

    // ACCESS-46
    @IsTest
    static void whoCanOpenItIsWhatSalesforceHasNotWhatTheBoxSays() {
        walls();
        Test.startTest(); // its own count of queries
        Id mapleId = maple();
        Assert.areEqual(true, sent(who('Oakley'), mapleId, new Map<String, Object>{ 'everyone' => true }).get('ok'));
        Id inside = [SELECT Id FROM Group WHERE Type = 'Organization'].Id;
        delete [SELECT Id FROM Kvell_Center__Share WHERE ParentId = :mapleId AND UserOrGroupId = :inside];
        System.runAs(who('Oakley')) {
            Assert.areEqual(false, KvellAccess.whoCanOpen(mapleId).get('everyone'));
        }
        Map<String, Map<String, Object>> people = listed(who('Oakley'), mapleId);
        for (String name : people.keySet()) Assert.areEqual(name == 'Dana' || name == 'Oakley', people.get(name).get('opens'), name);
        // Said again, it is shared again.
        Assert.areEqual(true, sent(who('Oakley'), mapleId, new Map<String, Object>{ 'everyone' => true }).get('ok'));
        for (Map<String, Object> p : listed(who('Oakley'), mapleId).values()) Assert.areEqual(true, p.get('opens'), String.valueOf(p));
    }

    // ACCESS-43 HIST-24
    @IsTest
    static void theOwnerCanBePutOutAndItPassesToTheAccessManagerWhoDidIt() {
        walls();
        Test.startTest(); // its own count of queries
        Id mapleId = maple();
        Id sam = who('Sam').Id;
        update new Kvell_Center__c(Id = mapleId, OwnerId = sam);
        choose('Sam', mapleId);
        Map<String, Object> done = sent(who('Oakley'), mapleId, new Map<String, Object>{ 'remove' => sam });
        Assert.areEqual(true, done.get('ok'), String.valueOf(done));
        Assert.areEqual(who('Oakley').Id, [SELECT OwnerId FROM Kvell_Center__c WHERE Id = :mapleId].OwnerId);
        Assert.areEqual('A change, and took over as its owner', [SELECT Label__c FROM Kvell_Change__c WHERE Id = :(Id) done.get('entryId')].Label__c);
        System.runAs(who('Sam')) {
            Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Center__c WITH USER_MODE]);
        }
        System.runAs(who('Dana')) {
            Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Center__c WITH USER_MODE], 'someone chosen stays');
        }
        Assert.areEqual(null, listed(who('Oakley'), mapleId).get('Sam').get('how'));
        // Putting out anyone else leaves the owner.
        choose('Sam', mapleId);
        done = sent(who('Oakley'), mapleId, new Map<String, Object>{ 'remove' => sam });
        Assert.areEqual('A change', [SELECT Label__c FROM Kvell_Change__c WHERE Id = :(Id) done.get('entryId')].Label__c);
        Assert.areEqual(who('Oakley').Id, [SELECT OwnerId FROM Kvell_Center__c WHERE Id = :mapleId].OwnerId);
    }

    // ACCESS-46 ACCESS-43
    @IsTest
    static void someoneChosenWhoIsNoLongerAKvellAdminIsListedToBeTakenOff() {
        walls();
        Test.startTest(); // its own count of queries
        Id mapleId = maple();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            delete [SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :who('Dana').Id AND PermissionSet.Name = 'Kvell_Admin'];
        }
        choose('Sam', mapleId);
        Map<String, Object> dana = listed(who('Oakley'), mapleId).get('Dana');
        Assert.areEqual('gone', dana.get('how'));
        Assert.areEqual(false, dana.get('opens'));
        Assert.isFalse(listed(who('Sam'), mapleId).containsKey('Dana'), 'only to whoever can take them off');
        Assert.areEqual(true, sent(who('Oakley'), mapleId, new Map<String, Object>{ 'remove' => who('Dana').Id }).get('ok'));
        Assert.isFalse(listed(who('Oakley'), mapleId).containsKey('Dana'));
    }

    // ACCESS-43 ACCESS-46 ACCESS-25
    @IsTest
    static void kvellAdminAndAccessManagerThroughAPermissionSetGroupCount() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            PermissionSetGroup g = new PermissionSetGroup(DeveloperName = 'Kvell_Example', MasterLabel = 'Kvell Example');
            insert g;
            for (PermissionSet s : [SELECT Id FROM PermissionSet WHERE Name IN ('Kvell_Admin', 'Kvell_Access_Manager')]) insert new PermissionSetGroupComponent(PermissionSetGroupId = g.Id, PermissionSetId = s.Id);
            Test.calculatePermissionSetGroup(g.Id);
            insert new PermissionSetAssignment(AssigneeId = who('Nobody').Id, PermissionSetGroupId = g.Id);
        }
        Id nobody = who('Nobody').Id;
        Assert.isTrue(KvellAccess.holders('Kvell_Admin').contains(nobody));
        Assert.areEqual(new Set<Id>{ nobody }, KvellRequestEmail.admins(who('Nobody').Email));
        Assert.areEqual('accessManager', listed(who('Oakley'), maple()).get('Nobody').get('how'));
        System.runAs(new User(Id = UserInfo.getUserId())) {
            update new User(Id = nobody, IsActive = false);
        }
        Assert.isFalse(KvellAccess.holders('Kvell_Admin').contains(nobody));
        // Kvell's address reads its admins once a transaction (as each email is); read again, they are gone.
        KvellRequestEmail.forgetAdmins();
        Assert.isTrue(KvellRequestEmail.admins(who('Nobody').Email).isEmpty(), 'no longer active');
    }

    // ACCESS-43 HIST-8
    @IsTest
    static void undoNeverSetsWhoCanOpenALocation() {
        walls();
        Id mapleId = maple();
        System.runAs(who('Oakley')) {
            for (Map<String, Object> was : new List<Map<String, Object>>{ new Map<String, Object>{ 'OwnerId' => who('Sam').Id }, new Map<String, Object>{ 'Only_People_Chosen__c' => false } }) {
                Kvell_Change__c entry = new Kvell_Change__c(Center__c = mapleId, Label__c = 'Renamed it', Area__c = 'Setup', Action__c = 'Changed', Records__c = JSON.serialize(new List<Object>{
                    new Map<String, Object>{ 'o' => 'Kvell_Center__c', 'id' => mapleId, 'op' => 'update', 'name' => 'It', 'before' => was, 'after' => was }
                }));
                insert entry;
                Test.setCreatedDate(entry.Id, Datetime.now().addMinutes(5));
                Assert.areEqual('Who can open this location is changed in Setup. Nothing was undone.',
                    refusal(KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => entry.Id, 'location' => mapleId }))));
            }
        }
    }

    // SETUP-100
    @IsTest
    static void theScreensAreToldWhichLocationsAreLimited() {
        walls();
        System.runAs(who('Blake')) {
            Assert.areEqual(true, ((List<Map<String, Object>>) KvellController.loadCenter(MONDAY, MONDAY, birch(), null).get('locations'))[0].get('limited'));
        }
        sent(who('Oakley'), birch(), new Map<String, Object>{ 'everyone' => true });
        System.runAs(who('Blake')) {
            Assert.areEqual(false, ((List<Map<String, Object>>) KvellController.loadCenter(MONDAY, MONDAY, birch(), null).get('locations'))[0].get('limited'));
        }
    }

    // ACCESS-46
    @IsTest
    static void aListTooLongToReadSaysSo() {
        walls();
        KvellAccess.most = 2;
        System.runAs(who('Oakley')) {
            Map<String, Object> answer = KvellAccess.whoCanOpen(maple());
            Assert.areEqual(true, answer.get('more'));
            Assert.areEqual(2, ((List<Object>) answer.get('people')).size());
        }
    }

    // ---------- none to open ----------

    // ACCESS-47
    @IsTest
    static void havingNoneToOpenIsToldFromThereBeingNoneAndBeginsNothing() {
        walls();
        Test.startTest(); // its own count of queries
        Map<String, Object> first = new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Center__c', 'ref' => 'r0', 'name' => 'Ours', 'fields' => new Map<String, Object>{
            'Name' => 'Ours', 'Open_Time__c' => '07:00', 'Close_Time__c' => '18:00', 'Open_Weekdays__c' => 'Monday', 'Time_Zone__c' => 'America/Chicago'
        } };
        Id mapleId = maple();
        System.runAs(who('Sam')) {
            Map<String, Object> loaded = KvellController.loadCenter(MONDAY, MONDAY, mapleId, null);
            Assert.isNull(loaded.get('location'));
            Assert.areEqual(true, loaded.get('noneToOpen'));
            Assert.areEqual(0, ((List<Object>) loaded.get('locations')).size());
            Assert.isFalse(JSON.serialize(loaded).contains('Example'), 'never which there are');
            for (Id at : new List<Id>{ null, mapleId }) Assert.areEqual(KvellLocations.NONE_TO_OPEN + ' Nothing was saved.', refusal(change(at, new List<Object>{ first })));
            Assert.areEqual(KvellLocations.NONE_TO_OPEN + ' Nothing was saved.', refusal(change(null, new List<Object>{ step('update', 'Kvell_Room__c', null, null) })));
            RestRequest req = new RestRequest();
            req.requestURI = '/services/apexrest/kvell/v1/center';
            req.params.putAll(new Map<String, String>{ 'from' => '2026-12-07', 'to' => '2026-12-08' });
            for (String named : new List<String>{ null, 'Maple Example', 'Oak' }) {
                req.params.put('location', named);
                Assert.areEqual(KvellLocations.NONE_TO_OPEN + ' Nothing was done.', KvellApi.handleGet(req).get('message'));
            }
        }
        System.runAs(who('Blake')) {
            Assert.areEqual(false, KvellController.loadCenter(MONDAY, MONDAY, null, null).get('noneToOpen'));
            // A second one, from what a tab at a location they can't open still holds, is refused too.
            refusal(change(mapleId, new List<Object>{ first }));
        }
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Center__c]);
    }

    // API-26 ACCESS-42
    @IsTest
    static void theConnectorNamesOnlyWhatTheAdminCanOpen() {
        walls();
        Id birchId = birch();
        System.runAs(who('Blake')) {
            RestRequest req = new RestRequest();
            req.requestURI = '/services/apexrest/kvell/v1/center';
            req.params.putAll(new Map<String, String>{ 'from' => '2026-12-07', 'to' => '2026-12-08', 'location' => 'Maple Example' });
            Assert.areEqual('No location is called "Maple Example" in Kvell. The locations are: Birch Example. Nothing was done.', KvellApi.handleGet(req).get('message'));
            req.params.remove('location');
            Assert.areEqual(birchId, KvellApi.handleGet(req).get('location'), 'the only one they can open');
            RestRequest act = new RestRequest();
            act.requestURI = '/services/apexrest/kvell/v1/act';
            act.requestBody = Blob.valueOf(JSON.serialize(new Map<String, Object>{ 'action' => 'change', 'change' => new Map<String, Object>{ 'seen' => fresh(), 'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'whoOpens', 'o' => 'Kvell_Center__c', 'id' => birchId, 'everyone' => true } } } }));
            Assert.areEqual('Please make that change in Kvell itself.', KvellApi.handlePost(act).get('message'));
        }
    }

    // ---------- what runs as someone else ----------

    /** Forwarded by this person to this location's own Kvell address (ACCESS-50), handled as runsAs. */
    private static Messaging.InboundEmailResult forwarded(String sender, User runsAs, Id to, String text) {
        Messaging.InboundEmail e = new Messaging.InboundEmail();
        e.fromAddress = who(sender).Email;
        e.plainTextBody = text;
        Messaging.InboundEnvelope envelope = new Messaging.InboundEnvelope();
        envelope.fromAddress = e.fromAddress;
        envelope.toAddress = [SELECT Kvell_Email__c FROM Kvell_Center__c WHERE Id = :to].Kvell_Email__c;
        Messaging.InboundEmailResult result;
        System.runAs(runsAs) {
            result = new KvellRequestEmail().handleInboundEmail(e, envelope);
        }
        return result;
    }

    // LEAVE-76 ACCESS-42 ACCESS-50 ACCESS-51
    @IsTest
    static void aForwardedEmailGoesOnlyToItsAddresssLocationAndOnlyFromAnAdminWhoCanOpenIt() {
        walls();
        Id birchId = birch();
        Id mapleId = maple();
        // Each location's own secret address, made up here (D242).
        update new List<Kvell_Center__c>{
            new Kvell_Center__c(Id = mapleId, Kvell_Email__c = 'maple.requests.madeup@example.invalid'),
            new Kvell_Center__c(Id = birchId, Kvell_Email__c = 'birch.requests.madeup@example.invalid')
        };
        User oakley = who('Oakley');
        // Blake opens only Birch: to Birch's address it is Birch's, though the address runs as someone who opens both.
        Assert.isTrue(forwarded('Blake', oakley, birchId, 'Ana Example is out').success);
        Assert.areEqual(birchId, [SELECT Center__c FROM Kvell_Request__c WHERE Source__c = 'Email'].Center__c);
        // Even naming a teacher only Maple has, mail to Birch's address stays Birch's.
        insert new Kvell_Teacher__c(Center__c = mapleId, Name = 'Max Sample', Role__c = 'Float', Active__c = true, Email__c = 'max@example.invalid');
        Assert.isTrue(forwarded('Blake', oakley, birchId, 'From: max@example.invalid\nOut').success);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Request__c WHERE Source__c = 'Email' AND Center__c != :birchId]);
        // To Maple's address, Blake, who can't open Maple, saves nothing there: flagged as suspicious, unanswered (ACCESS-51).
        for (Messaging.InboundEmailResult flagged : new List<Messaging.InboundEmailResult>{
            forwarded('Blake', oakley, mapleId, 'Ana Example is out'), forwarded('Sam', oakley, birchId, 'Ana Example is out') // Sam: chosen nowhere
        }) {
            Assert.isTrue(flagged.success);
            Assert.isNull(flagged.message);
        }
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Support_Log__c WHERE Where__c = :KvellRequestEmail.SUSPICIOUS_WHERE]);
        // Who opens both is never asked which: the address says.
        Assert.isTrue(forwarded('Oakley', oakley, mapleId, 'Ana Example is out').success);
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Request__c WHERE Source__c = 'Email' AND Center__c = :mapleId]);
        Assert.areEqual(KvellRequestEmail.NOT_SAVED, forwarded('Dana', who('Blake'), mapleId, 'Ana Example is out').message, 'an address that runs as someone who can\'t open it');
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Request__c WHERE Source__c = 'Email']);
    }

    // FORM-22 ACCESS-30
    @IsTest
    static void theTeachersFormReachesALocationItsSenderCanNotOpen() {
        walls();
        Id mapleId = maple();
        // FORM-25: Maple's own link, its key made up here.
        insert new Kvell_Form_Link__c(Name = 'Maple', Location__c = mapleId, Key__c = 'madeUpFormKeyForTests_mapleExample');
        System.runAs(who('Blake')) { // Kvell Admin grants what the form's guest may create; only the location is out of reach
            Assert.areEqual('sent', KvellTimeOffForm.send('ana@example.invalid', 'sick', String.valueOf(Date.today().addDays(3)), '', true, null, null, '', '', 9000, 'madeUpFormKeyForTests_mapleExample').outcome);
            Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Request__c WHERE Source__c = 'Form' WITH USER_MODE], 'and reads none of it back');
        }
        Kvell_Request__c r = [SELECT Center__c, Teacher__c FROM Kvell_Request__c WHERE Source__c = 'Form'];
        Assert.areEqual(mapleId, r.Center__c);
        Assert.areEqual(KvellTestLocations.one('Kvell_Teacher__c', mapleId), r.Teacher__c);
    }
}
