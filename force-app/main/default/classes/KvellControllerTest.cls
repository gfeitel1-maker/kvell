/**
 * Tests for KvellController. Every record here is invented. They run in Kvell's org on every
 * deploy (skills/deploy-to-org). The comment above each test names the protocol statements it
 * proves (docs/protocol/README.md).
 */
@IsTest
private class KvellControllerTest {
    private static final Date MONDAY = Date.newInstance(2026, 12, 7);

    /** An admin with only Kvell's permission set, so the tests check what the set really grants. */
    private static User admin() {
        User u = standardUser();
        PermissionSet kvell = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'];
        insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = kvell.Id);
        return u;
    }

    /** A Salesforce user without Kvell Admin. */
    private static User standardUser() {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvusr', Email = 'kvell.user@example.invalid', EmailEncodingKey = 'UTF-8',
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.user.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        insert u;
        return u;
    }

    @TestSetup
    static void makeCenter() {
        insert new Kvell_Center__c(
            Name = 'Test Center', Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0),
            Open_Weekdays__c = 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c = 'America/New_York'
        );
        Kvell_Age_Group__c toddlers = new Kvell_Age_Group__c(Name = 'Toddlers', Children_Per_Teacher__c = 4);
        insert toddlers;
        Kvell_Room__c room = new Kvell_Room__c(Name = 'Toddlers 1', Active__c = true, Child_Count__c = 8);
        insert room;
        insert new Kvell_Room_Age_Group__c(Room__c = room.Id, Age_Group__c = toddlers.Id);
        Kvell_Teacher__c ana = new Kvell_Teacher__c(Name = 'Ana Example', Role__c = 'Lead', Active__c = true);
        insert ana;
        insert new Kvell_Usual_Block__c(
            Teacher__c = ana.Id, Kind__c = 'Room', Room__c = room.Id, Weekday__c = 'Monday',
            Start_Time__c = Time.newInstance(7, 0, 0, 0), End_Time__c = Time.newInstance(18, 0, 0, 0)
        );
        insert new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = MONDAY);
        insert new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = MONDAY.addDays(30));
        Kvell_Special_Day__c trip = new Kvell_Special_Day__c(Name = 'Trip', Date__c = MONDAY, Closed__c = true);
        insert trip;
        insert new Kvell_Special_Day_Room__c(Special_Day__c = trip.Id, Room__c = room.Id);
    }

    // ACT-3
    @IsTest
    static void loadsSetupAndOnlyDatedRecordsInRange() {
        Map<String, List<SObject>> result;
        System.runAs(admin()) {
            result = KvellController.loadCenter(MONDAY, MONDAY.addDays(6));
        }
        Assert.areEqual(1, result.get('centers').size());
        Assert.areEqual(1, result.get('rooms').size());
        Assert.areEqual(1, result.get('roomAgeGroups').size());
        Assert.areEqual(1, result.get('usualBlocks').size());
        Assert.areEqual(1, result.get('absences').size(), 'the absence 30 days later is out of range');
        Assert.areEqual(1, result.get('specialDayRooms').size());
        Assert.isTrue(result.containsKey('covers'));
        Assert.isTrue(result.containsKey('dailyCounts'));
        System.runAs(admin()) {
            Assert.isNotNull(KvellController.loadCenter(MONDAY, MONDAY.addDays(62)), '62 days apart is allowed');
        }
    }

    // LEAVE-12
    @IsTest
    static void loadsEveryRequestNotYetAcceptedWhateverItsDates() {
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        insert new List<Kvell_Request__c>{
            new Kvell_Request__c(Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Set aside', Text__c = 'Can I have a day off?'),
            new Kvell_Request__c(Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Set aside', Text__c = 'Out in spring', Start_Date__c = MONDAY.addDays(120)),
            new Kvell_Request__c(Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'New', Text__c = 'Out next year', Start_Date__c = MONDAY.addDays(300)),
            new Kvell_Request__c(Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Accepted', Text__c = 'Out this week', Start_Date__c = MONDAY.addDays(1)),
            new Kvell_Request__c(Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Accepted', Text__c = 'Out in spring too', Start_Date__c = MONDAY.addDays(120))
        };
        Map<String, List<SObject>> result;
        System.runAs(admin()) {
            result = KvellController.loadCenter(MONDAY, MONDAY.addDays(6));
        }
        Set<String> texts = new Set<String>();
        for (SObject r : result.get('requests')) texts.add((String) r.get('Text__c'));
        Assert.areEqual(new Set<String>{ 'Can I have a day off?', 'Out in spring', 'Out next year', 'Out this week' }, texts,
            'set aside and new requests load whatever their dates; accepted ones only in the range');
    }

    // SETUP-13
    @IsTest
    static void loadsEverySpecialDayFromTheFirstDateOnwardWithItsRooms() {
        Kvell_Room__c room = [SELECT Id FROM Kvell_Room__c LIMIT 1];
        Kvell_Special_Day__c winterBreak = new Kvell_Special_Day__c(Name = 'Winter break', Date__c = MONDAY.addDays(120), Closed__c = true);
        Kvell_Special_Day__c lastWeek = new Kvell_Special_Day__c(Name = 'Last week', Date__c = MONDAY.addDays(-7), Closed__c = true);
        insert new List<Kvell_Special_Day__c>{ winterBreak, lastWeek };
        insert new Kvell_Special_Day_Room__c(Special_Day__c = winterBreak.Id, Room__c = room.Id);
        Map<String, List<SObject>> result;
        System.runAs(admin()) {
            result = KvellController.loadCenter(MONDAY, MONDAY.addDays(6));
        }
        Set<String> names = new Set<String>();
        for (SObject d : result.get('specialDays')) names.add((String) d.get('Name'));
        Assert.areEqual(new Set<String>{ 'Trip', 'Winter break' }, names,
            'special days load from the first date onward, however far ahead; not before it');
        Assert.areEqual(2, result.get('specialDayRooms').size(), 'and their rooms with them');
    }

    // ACT-3
    @IsTest
    static void refusesAMissingBackwardsOrTooLongRange() {
        User kvellAdmin = admin();
        for (List<Date> range : new List<List<Date>>{
            new List<Date>{ null, MONDAY },
            new List<Date>{ MONDAY, MONDAY.addDays(-1) },
            new List<Date>{ MONDAY, MONDAY.addDays(63) }
        }) {
            try {
                System.runAs(kvellAdmin) {
                    KvellController.loadCenter(range[0], range[1]);
                }
                Assert.fail('expected a refusal');
            } catch (AuraHandledException e) {
                Assert.isNotNull(e.getMessage());
            }
        }
    }

    // ACT-6 ACT-7
    @IsTest
    static void savesACoverChosenInAssignCover() {
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Kvell_Room__c room = [SELECT Id FROM Kvell_Room__c LIMIT 1];
        User kvellAdmin = admin();
        Id coverId;
        System.runAs(kvellAdmin) {
            coverId = KvellController.addCover(ana.Id, room.Id, MONDAY, '09:00', '10:30');
        }
        Kvell_Cover__c saved = [SELECT Start_Time__c, End_Time__c, Date__c FROM Kvell_Cover__c WHERE Id = :coverId];
        Assert.areEqual(Time.newInstance(9, 0, 0, 0), saved.Start_Time__c);
        Assert.areEqual(Time.newInstance(10, 30, 0, 0), saved.End_Time__c);
        Assert.areEqual(MONDAY, saved.Date__c);
        try {
            System.runAs(kvellAdmin) {
                KvellController.addCover(ana.Id, room.Id, MONDAY, '9am', '10:30');
            }
            Assert.fail('expected a refusal');
        } catch (AuraHandledException e) {
            Assert.isTrue(e.getMessage().contains('9am'));
        }
        Kvell_Cover__c whole = [SELECT Teacher__c, Room__c FROM Kvell_Cover__c WHERE Id = :coverId];
        Assert.areEqual(ana.Id, whole.Teacher__c);
        Assert.areEqual(room.Id, whole.Room__c);
        try {
            System.runAs(kvellAdmin) {
                KvellController.addCover(ana.Id, room.Id, MONDAY, '10:00', '09:00');
            }
            Assert.fail('expected the validation rule to refuse it');
        } catch (AuraHandledException e) {
            Assert.areEqual('End Time must be after Start Time.', e.getMessage(), 'the rule\'s own words');
        }
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Cover__c], 'refused covers are not saved');
    }

    // ACCESS-5
    @IsTest
    static void someoneWithoutKvellAdminCanNeitherLoadNorSave() {
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Kvell_Room__c room = [SELECT Id FROM Kvell_Room__c LIMIT 1];
        User outsider = standardUser();
        Boolean loaded = true;
        Boolean saved = true;
        System.runAs(outsider) {
            try {
                KvellController.loadCenter(MONDAY, MONDAY);
            } catch (QueryException e) {
                loaded = false; // user mode: no access to Kvell's objects
            }
            try {
                KvellController.addCover(ana.Id, room.Id, MONDAY, '09:00', '10:00');
            } catch (SecurityException e) {
                saved = false; // user mode: no access to create covers
            }
        }
        Assert.isFalse(loaded, 'a user without Kvell Admin must not load Kvell records');
        Assert.isFalse(saved, 'a user without Kvell Admin must not save a cover');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c]);
    }
}
