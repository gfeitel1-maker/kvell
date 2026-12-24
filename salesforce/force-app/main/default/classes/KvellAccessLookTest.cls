/**
 * Who Salesforce shows a department that Kvell refuses them, looked for once a day (KvellAccessJob;
 * docs/engineering/access-salesforce.md, "Who still sees a department in Salesforce"). Dana is in charge of Maple and Birch,
 * under a role above which are Casey, a Kvell Admin, and Sam, who holds a center's own copy of that set and isn't one. Oakley
 * sees every location by today's all-locations permission. Every name is invented.
 */
@IsTest
private class KvellAccessLookTest {
    @TestSetup
    static void aRoleAboveSomeoneLetIn() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            UserRole above = new UserRole(Name = 'Kvell example above', DeveloperName = 'Kvell_Example_Above');
            insert above;
            UserRole below = new UserRole(Name = 'Kvell example below', DeveloperName = 'Kvell_Example_Below', ParentRoleId = above.Id);
            insert below;
            PermissionSet copied = new PermissionSet(Name = 'Kvell_Example_Copy', Label = 'Kvell Example Copy');
            insert copied;
            insert new ObjectPermissions(
                ParentId = copied.Id, SobjectType = 'Kvell_Center__c', PermissionsRead = true, PermissionsCreate = false, PermissionsEdit = false,
                PermissionsDelete = false, PermissionsViewAllRecords = false, PermissionsModifyAllRecords = false
            );
            KvellTestAccess.person('Dana', new List<String>{ 'Kvell_Admin' }, below.Id);
            KvellTestAccess.person('Casey', new List<String>{ 'Kvell_Admin' }, above.Id);
            KvellTestAccess.person('Sam', new List<String>{ 'Kvell_Example_Copy' }, above.Id);
            KvellTestAccess.person('Oakley', new List<String>{ 'Kvell_Admin', 'Kvell_Overseer' }, null);
        }
        for (String name : new List<String>{ 'Maple Example', 'Birch Example', 'Cedar Example' }) KvellTestLocations.forPeopleChosen(name, KvellTestAccess.ZONE);
        KvellTestAccess.moveOver(new Map<String, Object>());
        List<Kvell_Center__c> all = [SELECT Id FROM Kvell_Center__c];
        update all; // the queue's from here on
        Map<String, Id> places = KvellTestAccess.locations();
        Map<String, User> people = KvellTestAccess.people();
        List<Object> parts = new List<Object>();
        for (Id place : places.values()) parts.add(KvellTestAccess.part(place, null));
        List<Object> users = new List<Object>();
        for (User u : people.values()) users.add(KvellTestAccess.user(u.Id, false));
        KvellTestAccess.keep(KvellTestAccess.center(parts, users, new List<Object>{
            KvellTestAccess.position(places.get('Maple'), people.get('Dana').Id, KvellTestAccess.day(-30), null), KvellTestAccess.position(places.get('Birch'), people.get('Dana').Id, KvellTestAccess.day(-30), null)
        }, new List<Object>()));
    }

    private static String kept() {
        return [SELECT Seen_Past__c FROM Kvell_Access__c].Seen_Past__c;
    }

    /** What was found, by person. The org the tests run in has people of its own, whom KvellTestAccess.run leaves out. */
    private static Map<String, Map<String, Object>> found() {
        Map<String, Map<String, Object>> byPerson = new Map<String, Map<String, Object>>();
        for (Object one : (List<Object>) ((Map<String, Object>) JSON.deserializeUntyped(kept())).get('Most')) {
            Map<String, Object> entry = (Map<String, Object>) one;
            byPerson.put((String) entry.get('User'), entry);
        }
        return byPerson;
    }

    // A role above someone let in is found, whether they hold Kvell's own set or a copy of it; who should see it isn't, nor who sees everything.
    @IsTest
    static void whoeverSalesforceShowsTooMuchIsFound() {
        Map<String, Id> places = KvellTestAccess.locations();
        Map<String, User> people = KvellTestAccess.people();
        Test.startTest(); // its own count of queries
        KvellTestAccess.run(true);
        Map<String, Map<String, Object>> past = found();
        for (String first : new List<String>{ 'Casey', 'Sam' }) {
            Map<String, Object> entry = past.get(people.get(first).Id);
            Assert.isNotNull(entry, first + ' is found: ' + kept());
            Assert.areEqual(2, entry.get('Count'), first + ' sees two');
            Assert.areEqual(JSON.serialize(new List<Id>{ places.get('Birch'), places.get('Maple') }), JSON.serialize(entry.get('First')), first + ': which, by name');
        }
        Assert.isFalse(past.containsKey(people.get('Dana').Id), 'the question opens both to Dana');
        Assert.isFalse(past.containsKey(people.get('Oakley').Id), 'who sees every location is named another way');
        Map<String, Object> look = (Map<String, Object>) JSON.deserializeUntyped(kept());
        Assert.areEqual(2, look.get('People'), 'how many people');
        Assert.areEqual(KvellTestAccess.day(0), look.get('Day'), 'the center\'s day');
        Assert.isNotNull(look.get('At'), 'when it finished');
        Assert.areEqual(new Set<String>{ 'Maple', 'Birch' }, KvellTestAccess.seen(people.get('Sam')), 'Salesforce does show them');
        Test.stopTest();
    }

    // Once a day, in the first run of the center's day; one that doesn't finish leaves the last as it was, and the next run looks again.
    @IsTest
    static void theLookIsOnceADayAndOnlyAWholeOneIsKept() {
        KvellTestAccess.run(true);
        String first = kept();
        Assert.isNotNull(first, 'the first run looks');
        Test.startTest(); // its own count of queries
        KvellTestAccess.run(true);
        Assert.areEqual(first, kept(), 'the next one that day doesn\'t');
        KvellAccessNow.atInTest = Datetime.now().addDays(1);
        KvellTestAccess.run(false);
        Assert.areEqual(first, kept(), 'nor does one a save asks for');
        KvellAccessJob stopped = new KvellAccessJob();
        Iterator<String> pieces = stopped.start(null).iterator();
        stopped.execute(null, new List<String>{ pieces.next() });
        Assert.isTrue(pieces.hasNext(), 'the next day it is to look again');
        stopped.finish(null);
        Assert.areEqual(first, kept(), 'one that stopped leaves the last');
        KvellTestAccess.run(true);
        Assert.areEqual(KvellTestAccess.day(1), ((Map<String, Object>) JSON.deserializeUntyped(kept())).get('Day'), 'and the next run looks');
        Test.stopTest();
    }

    // Past the most kept, those with the most departments are, and how many there were in all is still said.
    @IsTest
    static void onlySoManyAreKept() {
        KvellAccessJob.mostKept = 1;
        KvellTestAccess.run(true);
        Map<String, Object> look = (Map<String, Object>) JSON.deserializeUntyped(kept());
        Assert.areEqual(1, ((List<Object>) look.get('Most')).size(), 'one is kept');
        Assert.areEqual(2, look.get('People'), 'of all there are');
    }

    // A test's look asks about nobody but the people it is given, so a center with many admins can still install Kvell.
    @IsTest
    static void aTestLooksOnlyAtThePeopleItIsGiven() {
        Id sam = KvellTestAccess.people().get('Sam').Id;
        KvellAccessJob.askedInTest = new Set<Id>{ sam };
        KvellTestAccess.run(true);
        Assert.areEqual(new Set<String>{ sam }, found().keySet(), 'Casey, whom Salesforce shows as much, isn\'t asked about');
    }

    // With no day to go by, every hourly run looks: whoever is put in the queue after one is found by the next.
    @IsTest
    static void withNoDayEveryRunLooks() {
        Id dana = KvellTestAccess.people().get('Dana').Id;
        Map<String, Object> center = (Map<String, Object>) JSON.deserializeUntyped([SELECT Body_1__c FROM Kvell_Access__c].Body_1__c);
        center.put('zone', 'America/Nowhere');
        KvellTestAccess.keep(center);
        KvellTestAccess.run(true);
        Map<String, Object> look = (Map<String, Object>) JSON.deserializeUntyped(kept());
        Assert.isNull(look.get('Day'), 'there is no day');
        Assert.areEqual(0, look.get('People'), 'nobody opens a department, and Salesforce shows nobody one');
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new GroupMember(GroupId = KvellTestAccess.queue(), UserOrGroupId = dana);
        }
        Test.startTest(); // its own count of queries
        KvellTestAccess.run(true);
        Map<String, Object> entry = found().get(dana);
        Assert.isNotNull(entry, 'Dana is found: ' + kept());
        Assert.areEqual(3, entry.get('Count'), 'the queue owns all three');
        Test.stopTest();
    }
}
