/**
 * Salesforce's own shares of departments, matched to the access question (KvellAccessShares, KvellAccessJob, KvellAccessHourly,
 * KvellAccessNow; docs/engineering/access-salesforce.md, "Shares"), with real, separate people. Maple and Birch are under one
 * division, Cedar on its own. Dana is in charge of the division, Blake is let in to Birch, Sam to nothing, and Casey is a super
 * admin, which opens nothing. The queue owns all three. Every name is invented.
 */
@IsTest
private class KvellAccessSharesTest {
    private static final String DIVISION = 'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1';
    private static final Set<String> RIGHT = new Set<String>{ 'Maple Dana Chosen__c Edit', 'Birch Dana Chosen__c Edit', 'Birch Blake Chosen__c Edit' };

    private static Map<String, Id> places = new Map<String, Id>();
    private static Map<String, User> people = new Map<String, User>();

    @TestSetup
    static void threeDepartmentsAndFourPeople() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Dana', 'Blake', 'Sam', 'Casey' }) KvellTestAccess.person(first, new List<String>{ 'Kvell_Admin' }, null);
        }
        for (String name : new List<String>{ 'Maple Example', 'Birch Example', 'Cedar Example' }) KvellTestLocations.forPeopleChosen(name, KvellTestAccess.ZONE);
        KvellTestAccess.moveOver(new Map<String, Object>());
        List<Kvell_Center__c> all = [SELECT Id FROM Kvell_Center__c];
        update all; // the queue's from here on
        meet();
        KvellTestAccess.keep(usual());
    }

    private static void meet() {
        places = KvellTestAccess.locations();
        people = KvellTestAccess.people();
    }

    private static Map<String, Object> usual() {
        return access(
            new List<Object>{ KvellTestAccess.position(DIVISION, people.get('Dana').Id, KvellTestAccess.day(-30), null) },
            new List<Object>{ KvellTestAccess.letIn(places.get('Birch'), people.get('Blake').Id, KvellTestAccess.day(-30), KvellTestAccess.day(30)) }
        );
    }

    /** The three departments and four people, with these positions and let-ins. */
    private static Map<String, Object> access(List<Object> positions, List<Object> letIns) {
        List<Object> users = new List<Object>();
        for (String first : people.keySet()) users.add(KvellTestAccess.user(people.get(first).Id, first == 'Casey'));
        return KvellTestAccess.center(new List<Object>{
            KvellTestAccess.part(DIVISION, null), KvellTestAccess.part(places.get('Maple'), DIVISION), KvellTestAccess.part(places.get('Birch'), DIVISION), KvellTestAccess.part(places.get('Cedar'), null)
        }, users, positions, letIns);
    }

    /** A row made by hand, or left by something else. */
    private static void share(String place, String first, String reason, String level) {
        insert new Kvell_Center__Share(ParentId = places.get(place), UserOrGroupId = people.get(first).Id, RowCause = reason, AccessLevel = level);
    }

    private static Datetime sharesAt() {
        return [SELECT Shares_At__c FROM Kvell_Access__c].Shares_At__c;
    }

    private static Set<Id> rowIds() {
        return new Map<Id, Kvell_Center__Share>([SELECT Id FROM Kvell_Center__Share WHERE RowCause != 'Owner']).keySet().clone();
    }

    /** Saves something of a person's account, apart from the records a test has saved, as Salesforce asks. */
    private static void account(SObject row, String operation) {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            KvellTestAccess.plainly(operation, row);
        }
    }

    // ---------- everything, as the job does it ----------

    // From nothing but the access records, Salesforce's own job makes every share there should be, and Salesforce shows just those.
    @IsTest
    static void sharesAreWorkedOutFromNothing() {
        meet();
        delete [SELECT Id FROM Kvell_Center__Share WHERE RowCause != 'Owner'];
        String body = [SELECT Body_1__c FROM Kvell_Access__c].Body_1__c;
        Datetime before = Datetime.now().addSeconds(-1);
        Test.startTest();
        KvellAccessShares.matchEverything();
        Test.stopTest();
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), 'who may open what, and nobody else');
        Assert.areEqual(new Set<String>{ 'Maple', 'Birch' }, KvellTestAccess.seen(people.get('Dana')), 'in charge of the division');
        Assert.areEqual(new Set<String>{ 'Birch' }, KvellTestAccess.seen(people.get('Blake')), 'let in to one');
        Assert.isTrue(KvellTestAccess.seen(people.get('Sam')).isEmpty(), 'let in to none');
        Assert.isTrue(KvellTestAccess.seen(people.get('Casey')).isEmpty(), 'a super admin opens nothing by being one');
        Assert.isTrue(sharesAt() >= before, 'when they were found right: ' + sharesAt());
        Assert.areEqual(body, [SELECT Body_1__c FROM Kvell_Access__c].Body_1__c, 'the access records are as they were');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Access_Entry__c], 'and it is no change to access');
    }

    // Whatever is there and isn't wanted goes, whatever its reason; a row of the wrong kind is replaced; a second run changes nothing.
    @IsTest
    static void aRowOfTheWrongKindIsReplaced() {
        meet();
        delete [SELECT Id FROM Kvell_Center__Share WHERE RowCause != 'Owner'];
        share('Maple', 'Dana', 'Manual', 'Read'); // the person, not the reason
        share('Birch', 'Blake', 'Chosen__c', 'Read'); // the person and the reason, not Edit
        share('Birch', 'Dana', 'Every_Kvell_Admin__c', 'Edit');
        share('Birch', 'Sam', 'Chosen__c', 'Edit');
        share('Cedar', 'Casey', 'Manual', 'Edit'); // where nobody is let in
        insert new Kvell_Center__Share(ParentId = places.get('Cedar'), UserOrGroupId = [SELECT Id FROM Group WHERE Type = 'Organization'].Id, RowCause = 'Every_Kvell_Admin__c', AccessLevel = 'Edit');
        Assert.areEqual(6, KvellTestAccess.shares().size(), 'six that are wrong');
        KvellTestAccess.run(false);
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), 'only those wanted, each of the right kind');
        Set<Id> rows = rowIds();
        KvellTestAccess.run(false);
        Assert.areEqual(rows, rowIds(), 'the same rows after another run');
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Center__Share WHERE RowCause = 'Owner' AND UserOrGroupId = :KvellTestAccess.queue()], 'the queue\'s own stay');
    }

    // A location with no part wants no share, and those it has go.
    @IsTest
    static void aLocationWithNoPartIsSharedWithNobody() {
        meet();
        Map<String, Object> center = usual();
        ((List<Object>) center.get('parts')).remove(2); // Birch
        KvellTestAccess.keep(center);
        share('Birch', 'Blake', 'Chosen__c', 'Edit');
        KvellTestAccess.run(false);
        Assert.areEqual(new Set<String>{ 'Maple Dana Chosen__c Edit' }, KvellTestAccess.shares(), 'none at Birch');
    }

    // Records that can't be read open nothing, so every share goes; it is never called right, and is put back once they can be.
    @IsTest
    static void recordsThatCanNotBeReadLeaveNoShare() {
        meet();
        KvellTestAccess.run(false);
        Datetime last = sharesAt();
        Assert.isNotNull(last, 'found right once');
        KvellTestAccess.keepText('Maple');
        KvellTestAccess.run(false);
        Assert.isTrue(KvellTestAccess.shares().isEmpty(), 'nobody opens anything');
        Assert.areEqual(last, sharesAt(), 'not called right');
        // Nor is there a day in a zone Salesforce doesn't know.
        Map<String, Object> center = usual();
        KvellTestAccess.keep(center);
        KvellTestAccess.run(false);
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), 'readable again');
        center.put('zone', 'America/Nowhere');
        KvellTestAccess.keep(center);
        KvellTestAccess.past('update', new Kvell_Access__c(Id = [SELECT Id FROM Kvell_Access__c].Id, Shares_At__c = null)); // two runs can end in one second
        KvellTestAccess.run(false);
        Assert.isTrue(KvellTestAccess.shares().isEmpty(), 'no day, so nobody opens anything');
        Assert.isNull(sharesAt(), 'nor is that called right');
    }

    // ---------- first and last days ----------

    // A position ends after its last day, and the next begins on its first, at midnight where the center is.
    @IsTest
    static void aPositionRunsFromItsFirstDayToItsLast() {
        meet();
        Map<String, Object> first = KvellTestAccess.position(DIVISION, people.get('Dana').Id, '2026-12-01', '2026-12-15');
        Map<String, Object> next = KvellTestAccess.position(places.get('Maple'), people.get('Sam').Id, '2026-12-16', null);
        KvellTestAccess.keep(access(new List<Object>{ first, next }, new List<Object>()));
        KvellAccessNow.atInTest = Datetime.newInstanceGmt(2026, 12, 16, 4, 59, 0); // a minute before midnight in New York, already the 16th in GMT
        KvellTestAccess.run(false);
        Assert.areEqual(new Set<String>{ 'Maple Dana Chosen__c Edit', 'Birch Dana Chosen__c Edit' }, KvellTestAccess.shares(), 'its last day');
        KvellAccessNow.atInTest = Datetime.newInstanceGmt(2026, 12, 16, 5, 0, 0);
        Assert.areEqual(new Set<String>{ 'Maple', 'Birch' }, KvellTestAccess.seen(people.get('Dana')), 'Salesforce still shows it until the job has run');
        KvellTestAccess.run(false);
        Assert.areEqual(new Set<String>{ 'Maple Sam Chosen__c Edit' }, KvellTestAccess.shares(), 'the next one\'s first day');
        Assert.isTrue(KvellTestAccess.seen(people.get('Dana')).isEmpty(), 'and Dana sees nothing');
    }

    // ---------- who is off ----------

    // Someone whose account is off, frozen or without Kvell Admin has no share, and has it again after the next run once they are back.
    @IsTest
    static void someoneTurnedOffHasNoShare() {
        meet();
        Id dana = people.get('Dana').Id;
        KvellTestAccess.run(false);
        Test.startTest(); // its own count of queries
        Set<String> without = new Set<String>{ 'Birch Blake Chosen__c Edit' };
        account(new User(Id = dana, IsActive = false), 'update');
        KvellTestAccess.run(false);
        Assert.areEqual(without, KvellTestAccess.shares(), 'inactive');
        account(new User(Id = dana, IsActive = true), 'update');
        KvellTestAccess.run(false);
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), 'active again');
        UserLogin login = [SELECT Id FROM UserLogin WHERE UserId = :dana];
        login.IsFrozen = true;
        account(login, 'update');
        KvellTestAccess.run(false);
        Assert.areEqual(without, KvellTestAccess.shares(), 'frozen');
        login.IsFrozen = false;
        account(login, 'update');
        PermissionSetAssignment held = [SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :dana AND PermissionSet.Name = 'Kvell_Admin'];
        account(held, 'delete');
        KvellTestAccess.run(false);
        Assert.areEqual(without, KvellTestAccess.shares(), 'without Kvell Admin');
        Test.stopTest();
    }

    // Who is off is told alike to a Kvell Admin who may see no accounts, and handing over changes nothing it is given.
    @IsTest
    static void whoIsOffIsToldWhoeverAsks() {
        meet();
        UserLogin login = [SELECT Id FROM UserLogin WHERE UserId = :people.get('Blake').Id];
        login.IsFrozen = true;
        account(login, 'update');
        Map<String, Object> center = usual();
        List<Object> users = (List<Object>) center.get('users');
        users.add(new Map<String, Object>{ 'Id' => 'u1', 'Person' => 'an id Salesforce never gave' });
        users.add(new Map<String, Object>{ 'Id' => ((String) people.get('Dana').Id).left(15), 'Person' => 'an id written short' });
        users.add(7);
        String given = JSON.serialize(center);
        System.runAs(people.get('Sam')) {
            Set<String> off = KvellAccessNow.off(center);
            Assert.areEqual(new Set<String>{ people.get('Blake').Id, 'u1', ((String) people.get('Dana').Id).left(15) }, off, 'the frozen one, and ids that are nobody\'s');
            Assert.isTrue(KvellAccessNow.isOff(people.get('Blake').Id) && !KvellAccessNow.isOff(people.get('Dana').Id), 'the same of one person');
            Map<String, Object> handed = KvellAccessNow.handedOver(center, off);
            Assert.isTrue(KvellMay.opens(handed, people.get('Blake').Id, KvellTestAccess.day(0)).isEmpty(), 'they open nothing');
            Assert.areEqual(new Set<String>{ DIVISION, places.get('Maple'), places.get('Birch') }, KvellMay.opens(handed, people.get('Dana').Id, KvellTestAccess.day(0)), 'and nobody else is touched');
        }
        Assert.areEqual(given, JSON.serialize(center), 'what was given');
        Assert.isTrue(KvellAccessNow.off(null).isEmpty(), 'no records');
        Assert.isNull(KvellAccessNow.handedOver(null, new Set<String>()), 'no records');
    }

    // Today is the center's own day, and there is none in a zone that isn't one by that very name.
    @IsTest
    static void todayIsTheCentersOwnDay() {
        KvellAccessNow.atInTest = Datetime.newInstanceGmt(2026, 12, 16, 4, 59, 0);
        Map<String, String> days = new Map<String, String>{ 'America/New_York' => '2026-12-15', 'Asia/Tokyo' => '2026-12-16', 'GMT' => '2026-12-16' };
        for (String zone : days.keySet()) Assert.areEqual(days.get(zone), KvellAccessNow.day(new Map<String, Object>{ 'zone' => zone }), zone);
        for (Object zone : new List<Object>{ null, '', ' ', 7, 'America/Nowhere', 'america/new_york' }) {
            Assert.isNull(KvellAccessNow.day(new Map<String, Object>{ 'zone' => zone }), 'zone ' + zone);
        }
        Assert.isNull(KvellAccessNow.day(null), 'no records');
    }

    // ---------- in a save ----------

    // Access that ran out changes no answer when it is ended, but its share goes; other people's rows elsewhere aren't looked at.
    @IsTest
    static void aShareLeftByAccessThatRanOutGoesWhenItIsEnded() {
        meet();
        Id blake = people.get('Blake').Id;
        Map<String, Object> before = usual();
        ((Map<String, Object>) ((List<Object>) before.get('letIns'))[0]).put('To', KvellTestAccess.day(-1));
        KvellTestAccess.keep(before);
        delete [SELECT Id FROM Kvell_Center__Share WHERE RowCause != 'Owner'];
        share('Birch', 'Blake', 'Chosen__c', 'Edit'); // the job hasn't run since
        share('Cedar', 'Sam', 'Manual', 'Read'); // someone else's, for the hourly run
        Map<String, Object> now = usual();
        now.put('letIns', new List<Object>());
        Set<String> parts = new Set<String>{ places.get('Maple'), places.get('Birch'), places.get('Cedar') };
        Assert.areEqual(KvellMay.whoOpens(before, parts, KvellTestAccess.day(0)), KvellMay.whoOpens(now, parts, KvellTestAccess.day(0)), 'no answer changes');
        Integer jobs = KvellTestAccess.jobs();
        System.runAs(people.get('Casey')) { // whoever changes access needs no right to the shares themselves
            Map<String, Object> saved = now.clone();
            saved.put('record', new List<Object>{ new Map<String, Object>{ 'What' => 'ended', 'User' => (String) blake } });
            KvellAccessStore.lock();
            KvellAccessStore.save(saved);
            KvellAccessShares.match(new Set<Id>(), new Set<Id>{ blake });
        }
        Assert.areEqual(new Set<String>{ 'Cedar Sam Manual Read' }, KvellTestAccess.shares(), 'Blake\'s is gone');
        Assert.areEqual(jobs, KvellTestAccess.jobs(), 'nothing is left for the job');
    }

    // The departments named are matched whole, and of the others only the people named: what each should have, too.
    @IsTest
    static void aSaveMatchesWhatItIsAsked() {
        meet();
        delete [SELECT Id FROM Kvell_Center__Share WHERE RowCause != 'Owner'];
        share('Maple', 'Sam', 'Manual', 'Edit');
        share('Birch', 'Sam', 'Manual', 'Edit');
        KvellAccessShares.match(new Set<Id>{ places.get('Maple') }, new Set<Id>{ people.get('Blake').Id });
        Assert.areEqual(new Set<String>{ 'Maple Dana Chosen__c Edit', 'Birch Sam Manual Edit', 'Birch Blake Chosen__c Edit' }, KvellTestAccess.shares(), 'Maple whole, and Blake everywhere');
    }

    // Past the most rows a save writes, deletes come first, those of the people named before any; the job does the rest.
    @IsTest
    static void whatASaveCanNotWriteTheJobDoes() {
        meet();
        delete [SELECT Id FROM Kvell_Center__Share WHERE RowCause != 'Owner'];
        share('Maple', 'Casey', 'Manual', 'Edit');
        share('Birch', 'Casey', 'Manual', 'Edit');
        share('Cedar', 'Sam', 'Manual', 'Edit');
        KvellAccessShares.mostInSave = 1;
        Integer jobs = KvellTestAccess.jobs();
        Test.startTest();
        KvellAccessShares.match(new Set<Id>(places.values()), new Set<Id>{ people.get('Sam').Id });
        Assert.areEqual(new Set<String>{ 'Maple Casey Manual Edit', 'Birch Casey Manual Edit' }, KvellTestAccess.shares(), 'Sam\'s first, and nobody is added');
        Assert.areEqual(jobs + 1, KvellTestAccess.jobs(), 'the rest is asked of the job');
        KvellAccessShares.matchEverything();
        Assert.areEqual(jobs + 1, KvellTestAccess.jobs(), 'one waiting is enough');
        Test.stopTest();
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), 'and the job has done it');
    }

    // Deletes that fit are all made before anyone is added.
    @IsTest
    static void aSaveAddsOnlyWhatThereIsRoomForAfterItsDeletes() {
        meet();
        delete [SELECT Id FROM Kvell_Center__Share WHERE RowCause != 'Owner'];
        share('Maple', 'Casey', 'Manual', 'Edit');
        share('Birch', 'Casey', 'Manual', 'Edit');
        KvellAccessShares.mostInSave = 3;
        Test.startTest();
        KvellAccessShares.match(new Set<Id>(places.values()), new Set<Id>());
        Set<String> rows = KvellTestAccess.shares();
        Assert.isTrue(rows.size() == 1 && RIGHT.containsAll(rows), 'both deleted, and one of three added: ' + rows);
        Test.stopTest();
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), 'the job adds the others');
    }

    // A row Salesforce won't delete undoes nothing else, and the job is asked at once; so is it for one it won't add.
    @IsTest
    static void aRowThatFailsUndoesNothingElse() {
        meet();
        delete [SELECT Id FROM Kvell_Center__Share WHERE RowCause != 'Owner'];
        share('Maple', 'Casey', 'Manual', 'Edit');
        share('Birch', 'Sam', 'Manual', 'Edit');
        Integer jobs = KvellTestAccess.jobs();
        Test.startTest();
        KvellAccessShares.refusedInTest = people.get('Casey').Id;
        KvellAccessShares.match(new Set<Id>(places.values()), new Set<Id>());
        Set<String> rows = RIGHT.clone();
        rows.add('Maple Casey Manual Edit');
        Assert.areEqual(rows, KvellTestAccess.shares(), 'every other row is right');
        Assert.areEqual(jobs + 1, KvellTestAccess.jobs(), 'and the job is asked');
        KvellAccessShares.refusedInTest = null; // the job runs next
        Test.stopTest();
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), 'which puts it right');
    }

    // Someone else holding the access lock stops a save's matching before anything is written.
    @IsTest
    static void aSaveWaitsForTheAccessLock() {
        meet();
        Set<Id> rows = rowIds();
        KvellAccessStore.busyInTest = true;
        try {
            KvellAccessShares.match(new Set<Id>(places.values()), new Set<Id>());
            Assert.fail('matched without the lock');
        } catch (KvellAccessStore.BusyException e) {
            Assert.areEqual(rows, rowIds(), 'nothing is written');
        }
    }

    // ---------- a run that fails, and the hour ----------

    // A run that fails, whole or by a row, says so by leaving when they were last right as it was; the next puts it right.
    @IsTest
    static void aFailedRunIsPutRightByTheNext() {
        meet();
        delete [SELECT Id FROM Kvell_Center__Share WHERE RowCause != 'Owner'];
        share('Cedar', 'Sam', 'Manual', 'Edit');
        KvellAccessStore.busyInTest = true;
        KvellTestAccess.run(false);
        Assert.areEqual(new Set<String>{ 'Cedar Sam Manual Edit' }, KvellTestAccess.shares(), 'nothing done');
        Assert.isNull(sharesAt(), 'and never called right');
        KvellAccessStore.busyInTest = false;
        KvellAccessShares.refusedInTest = people.get('Sam').Id;
        KvellTestAccess.run(false);
        Set<String> rows = RIGHT.clone();
        rows.add('Cedar Sam Manual Edit');
        Assert.areEqual(rows, KvellTestAccess.shares(), 'all but the row that failed');
        Assert.isNull(sharesAt(), 'not right yet');
        // A piece that never ends well is told from one that does.
        KvellAccessShares.refusedInTest = null;
        KvellAccessJob stopped = new KvellAccessJob(false);
        stopped.start(null);
        stopped.finish(null);
        Assert.isNull(sharesAt(), 'nor when a piece stopped');
        KvellTestAccess.run(false);
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), 'the next run puts it right');
        Assert.isNotNull(sharesAt(), 'and says so');
    }

    // The hourly class, scheduled as the move will, finds the worker by name and asks for one run.
    @IsTest
    static void everyHourOneRunIsAskedFor() {
        meet();
        // Looked at today already, so the run is one piece, all Salesforce runs in a test.
        KvellTestAccess.past('update', new Kvell_Access__c(Id = [SELECT Id FROM Kvell_Access__c].Id, Seen_Past__c = JSON.serialize(new Map<String, Object>{ 'Day' => KvellTestAccess.day(0) })));
        Integer jobs = KvellTestAccess.jobs();
        Test.startTest();
        System.schedule('Kvell access, a test ' + Crypto.getRandomInteger(), '0 5 * * * ?', new KvellAccessHourly());
        Test.stopTest();
        Assert.areEqual(jobs + 1, KvellTestAccess.jobs(), 'one run');
    }

    // While a run is waiting or running, the hour asks for no other.
    @IsTest
    static void theHourDoesNothingWhileOneIsRunning() {
        meet();
        Integer jobs = KvellTestAccess.jobs();
        Test.startTest();
        KvellAccessShares.matchEverything();
        new KvellAccessHourly().execute(null);
        Assert.areEqual(jobs + 1, KvellTestAccess.jobs(), 'the first alone');
        Test.stopTest();
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), 'which has run');
    }
}
