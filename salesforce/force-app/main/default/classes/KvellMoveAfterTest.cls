/**
 * What follows a center's move to People and access (KvellMoveStep, KvellMoveTidy, KvellMove, KvellMoveSince; docs/engineering/access-move.md,
 * "The switch" and "The check"): each piece done, done twice, and gone on with after a stop, and the check of who opens what. Every
 * test begins in a center just moved over, with nothing tidied yet. Every name is invented.
 */
@IsTest
private class KvellMoveAfterTest {
    /** Every share once all of it is done: just who the question opens each location to. */
    private static final Set<String> RIGHT = new Set<String>{
        'Maple Dana Chosen__c Edit', 'Maple Blake Chosen__c Edit', 'Maple Sam Chosen__c Edit', 'Maple Oakley Chosen__c Edit', 'Maple Casey Chosen__c Edit', 'Birch Dana Chosen__c Edit',
        'Birch Oakley Chosen__c Edit', 'Birch Casey Chosen__c Edit', 'Cedar Blake Chosen__c Edit', 'Cedar Oakley Chosen__c Edit', 'Cedar Casey Chosen__c Edit'
    };

    @TestSetup
    static void aCenterJustMovedOver() {
        KvellTestMove.makeUsual();
        Test.startTest(); // its own count of queries
        KvellTestMove.openAndLook();
        KvellTestMove.move(KvellTestMove.usual());
        Test.stopTest();
    }

    /**
     * Test.stopTest, without the hourly job this test scheduled: Salesforce would run it there and then, looking at everyone the org itself
     * has, in more pieces than a test may have it run.
     */
    private static void endTest() {
        Id job = hourly();
        if (job != null) System.abortJob(job);
        Test.stopTest();
    }

    /** This step alone, whatever it asks for next: "" for nothing. */
    private static String done(String what) {
        KvellMove.askedInTest.clear();
        KvellTestMove.work(what, null);
        return String.join(KvellMove.askedInTest, ' ');
    }

    /** Everything that is left, in order, as the steps ask for it. */
    private static void goOn() {
        KvellMove.askedInTest.clear(); // what a step done by itself asked for
        KvellTestMove.ok(KvellTestMove.sent(KvellTestMove.doing('goOn')), 'go on');
        Assert.areEqual(new List<String>{ 'schedule' }, KvellMove.askedInTest, 'from the first piece');
        KvellTestMove.work();
    }

    private static Set<Id> withTheOldPermission() {
        Set<Id> found = new Set<Id>();
        for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSet.Name = 'Kvell_Overseer' AND AssigneeId IN :new Map<Id, User>(KvellTestMove.people.values()).keySet()]) found.add(a.AssigneeId);
        return found;
    }

    private static Id hourly() {
        List<CronTrigger> found = [SELECT Id FROM CronTrigger WHERE CronJobDetail.Name = :KvellMoveStep.JOB_NAME];
        Assert.isTrue(found.size() < 2, 'never two of them');
        return found.isEmpty() ? null : found[0].Id;
    }

    private static void assertAllDone(String what) {
        Assert.isNotNull(hourly(), what + ': the hourly job is there');
        for (Kvell_Center__c c : [SELECT Name, OwnerId, Only_People_Chosen__c FROM Kvell_Center__c]) {
            Assert.areEqual(KvellTestAccess.queue(), c.OwnerId, what + ': the queue owns ' + c.Name);
            Assert.isTrue(c.Only_People_Chosen__c, what + ': kept to the people chosen, ' + c.Name);
        }
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), what + ': each share is the question\'s');
        Assert.isTrue(withTheOldPermission().isEmpty(), what + ': nobody holds the old permission');
    }

    // ---------- the pieces ----------

    // Each piece asks for the next, and the move is done when the last has found every share right.
    @IsTest
    static void eachPieceDoesItsPartAndAsksForTheNext() {
        KvellTestMove.meet();
        Assert.areEqual(new List<String>{ 'job', 'location Birch', 'location Cedar', 'location Maple', 'oldPermission', 'matching' }, kinds(KvellTestMove.left(KvellTestMove.page())), 'all of it is left');
        Assert.areEqual('tidy', done('schedule'), 'the hourly job, then the tidying');
        Assert.isNotNull(hourly(), 'it is there');
        Assert.areEqual('oldPermission', done('tidy'), 'then the old permission');
        Assert.areEqual('match', done('oldPermission'), 'then the shares once more');
        Test.startTest(); // its own count of queries
        Assert.areEqual(new List<String>{ 'matching' }, KvellTestMove.left(KvellTestMove.page()), 'the one thing left');
        Assert.areEqual('', done('match'), 'and that is the last');
        assertAllDone('at the end');
        Map<String, Object> page = KvellTestMove.page();
        Assert.areEqual('done', page.get('stage'), 'the move is done');
        Assert.areEqual(new List<String>(), KvellTestMove.left(page), 'with nothing left');
        Assert.isNotNull(((Map<String, Object>) page.get('salesforce')).get('sharesAt'), 'and it says when the shares were right');
        endTest();
    }

    /** What is left, with the old permission said once however many hold it. */
    private static List<String> kinds(List<String> left) {
        List<String> found = new List<String>();
        for (String one : left) {
            String said = one.startsWith('oldPermission') ? 'oldPermission' : one;
            if (!found.contains(said)) found.add(said);
        }
        return found;
    }

    // Any piece done a second time changes nothing more.
    @IsTest
    static void eachPieceCanBeDoneTwice() {
        KvellTestMove.meet();
        done('schedule');
        Id job = hourly();
        done('schedule');
        Assert.areEqual(job, hourly(), 'the same hourly job');
        done('tidy');
        done('oldPermission');
        String shares = JSON.serialize([SELECT Id FROM Kvell_Center__Share ORDER BY Id]);
        Test.startTest(); // its own count of queries
        done('tidy');
        done('oldPermission');
        done('match');
        done('match');
        Assert.areEqual(shares, JSON.serialize([SELECT Id FROM Kvell_Center__Share ORDER BY Id]), 'the same shares, none made again');
        assertAllDone('twice over');
        endTest();
    }

    // Stopped after the hourly job, whoever made the move goes on: once, and not again while it runs.
    @IsTest
    static void whoeverMadeTheMoveGoesOn() {
        KvellTestMove.meet();
        done('schedule');
        KvellMove.askedInTest.clear();
        KvellTestMove.ok(KvellTestMove.sent(KvellTestMove.doing('goOn')), 'while it runs');
        Assert.isTrue(KvellMove.askedInTest.isEmpty(), 'nothing is started twice');
        KvellMove.runningInTest = false;
        Test.startTest(); // its own count of queries
        goOn();
        assertAllDone('gone on');
        KvellTestMove.ok(KvellTestMove.sent(KvellTestMove.doing('goOn')), 'with nothing left');
        Assert.isTrue(KvellMove.askedInTest.isEmpty(), 'nothing is started');
        endTest();
    }

    // So does any super admin, by the button People and access has for what is left in Salesforce, which names it.
    @IsTest
    static void aSuperAdminGoesOnFromPeopleAndAccess() {
        KvellTestMove.meet();
        KvellMove.runningInTest = false;
        KvellTestMove.fresh();
        System.runAs(KvellTestMove.people.get('Casey')) {
            Map<String, Object> salesforce = (Map<String, Object>) KvellPeople.page().get('salesforce');
            Assert.isFalse(((List<Object>) salesforce.get('moveLeft')).isEmpty(), 'it says that something is left');
            Assert.areEqual(true, KvellPeople.finish(KvellTestMove.idOf('Casey')).get('ok'), 'put this right');
        }
        Assert.areEqual(new List<String>{ 'schedule' }, KvellMove.askedInTest, 'goes on with the move');
        Test.startTest(); // its own count of queries
        KvellTestMove.work();
        assertAllDone('by a super admin');
        endTest();
    }

    // A department with a share that can't be saved is put back whole, keeps its owner, and is named until it can be.
    @IsTest
    static void aDepartmentWhoseSharesCanNotBeSavedStaysAsItWas() {
        KvellTestMove.meet();
        done('schedule');
        String before = JSON.serialize([SELECT Id, OwnerId, Only_People_Chosen__c FROM Kvell_Center__c WHERE Name != 'Birch Example' ORDER BY Id]);
        KvellAccessShares.refusedInTest = KvellTestMove.people.get('Blake').Id; // who has no share yet: Maple is every admin's, and Cedar is Blake's own
        done('tidy');
        KvellAccessShares.refusedInTest = null;
        Assert.areEqual(before, JSON.serialize([SELECT Id, OwnerId, Only_People_Chosen__c FROM Kvell_Center__c WHERE Name != 'Birch Example' ORDER BY Id]), 'the two are as they were');
        Assert.isTrue(KvellTestAccess.seen(KvellTestMove.people.get('Blake')).contains('Cedar'), 'and an owner with no share still sees their own');
        Assert.areEqual(new List<String>{ 'location Cedar', 'location Maple' }, locationsLeft(), 'both are named, and Birch is done');
        KvellMove.runningInTest = false;
        Test.startTest(); // its own count of queries
        goOn();
        assertAllDone('once it can be saved');
        endTest();
    }

    // While a department is as it was, whoever would lose sight of it without the old permission keeps that, and is named. Someone it shows nothing they open loses it.
    @IsTest
    static void theOldPermissionStaysWhileItAloneShowsADepartment() {
        KvellTestMove.meet();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new PermissionSetAssignment(AssigneeId = KvellTestMove.idOf('Riley'), PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Overseer'].Id);
        }
        done('schedule');
        KvellAccessStore.busyInTest = true; // someone else is changing access all the while
        done('tidy');
        KvellAccessStore.busyInTest = false;
        done('oldPermission');
        User oakley = KvellTestMove.people.get('Oakley');
        Assert.areEqual(new Set<Id>{ oakley.Id, KvellTestMove.people.get('Casey').Id }, withTheOldPermission(), 'the two super admins, who have no share yet, and not Riley, who opens nothing');
        Assert.areEqual(new Set<String>{ 'Maple', 'Birch', 'Cedar' }, KvellTestAccess.seen(oakley), 'so nothing disappears');
        Assert.isTrue(KvellTestMove.left(KvellTestMove.page()).contains('oldPermission Oakley'), 'and it is named');
        KvellMove.runningInTest = false;
        Test.startTest(); // its own count of queries
        goOn();
        assertAllDone('gone on');
        Assert.areEqual(new Set<String>{ 'Maple', 'Birch', 'Cedar' }, KvellTestAccess.seen(oakley), 'by their own shares now');
        endTest();
    }

    private static List<String> locationsLeft() {
        List<String> found = new List<String>();
        for (String one : KvellTestMove.left(KvellTestMove.page())) if (one.startsWith('location')) found.add(one);
        return found;
    }

    // The old permission held through a group is only named, with the group, and the move isn't done until someone takes it.
    @IsTest
    static void theOldPermissionThroughAGroupIsNamed() {
        KvellTestMove.meet();
        PermissionSetGroup g = new PermissionSetGroup(DeveloperName = 'Kvell_Example', MasterLabel = 'Kvell Example');
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert g;
            insert new PermissionSetGroupComponent(PermissionSetGroupId = g.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Overseer'].Id);
            Test.calculatePermissionSetGroup(g.Id);
            insert new PermissionSetAssignment(AssigneeId = KvellTestMove.people.get('Sam').Id, PermissionSetGroupId = g.Id);
        }
        done('schedule');
        done('tidy');
        done('oldPermission');
        Test.startTest(); // its own count of queries
        done('match');
        Map<String, Object> page = KvellTestMove.page();
        Assert.areEqual(new List<String>{ 'oldPermission Sam by Kvell Example', 'matching' }, KvellTestMove.left(page), 'the one Kvell can\'t take');
        Assert.areEqual('moved', page.get('stage'), 'so it isn\'t done');
        System.runAs(new User(Id = UserInfo.getUserId())) {
            delete [SELECT Id FROM PermissionSetAssignment WHERE PermissionSetGroupId = :g.Id];
        }
        done('match');
        Assert.areEqual('done', KvellTestMove.page().get('stage'), 'the next matching finishes it');
        endTest();
    }

    // The hourly job that is there and hasn't found the shares right for over 3 hours, as when whoever it ran as is gone, is scheduled afresh.
    @IsTest
    static void anHourlyJobThatIsLateIsScheduledAgain() {
        KvellTestMove.meet();
        done('schedule');
        Id job = hourly();
        Assert.isFalse(KvellTestMove.left(KvellTestMove.page()).contains('job'), 'just scheduled');
        KvellAccessNow.atInTest = Datetime.now().addHours(4);
        Assert.isTrue(KvellTestMove.left(KvellTestMove.page()).contains('job'), 'late, it is left to do');
        done('schedule');
        Assert.areNotEqual(job, hourly(), 'another in its place');
    }

    // ---------- the check ----------

    // What changed since is named with the entry that changed it, and a change past People and access as one no entry explains.
    @IsTest
    static void theCheckNamesWhatChangedSince() {
        KvellTestMove.meet();
        System.runAs(KvellTestMove.people.get('Casey')) {
            Map<String, Object> removed = KvellPeople.change(JSON.serialize(new Map<String, Object>{ 'do' => 'remove', 'user' => KvellTestMove.idOf('Dana') }));
            Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
        }
        System.runAs(new User(Id = UserInfo.getUserId())) {
            delete [SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :KvellTestMove.people.get('Sam').Id AND PermissionSet.Name = 'Kvell_Admin'];
        }
        Test.startTest(); // its own count of queries
        Map<String, Object> page = KvellTestMove.page();
        Set<String> checked = KvellTestMove.checked(page);
        for (String one : new List<String>{ 'Maple Dana inCharge = null removed', 'Birch Dana letIn = null removed', 'Maple Sam inCharge = null unexplained', 'Cedar Blake inCharge = inCharge' }) {
            Assert.isTrue(checked.contains(one), one + ', of ' + checked);
        }
        Map<String, Object> check = (Map<String, Object>) page.get('check');
        Set<Object> supers = new Set<Object>{ KvellTestMove.idOf('Oakley'), KvellTestMove.idOf('Casey') };
        Map<String, Object> both = (Map<String, Object>) check.get('supers');
        Assert.areEqual(supers, new Set<Object>((List<Object>) both.get('said')), 'the super admins the yes named');
        Assert.areEqual(supers, new Set<Object>((List<Object>) both.get('now')), 'and those there are');
        Assert.areEqual(new List<Object>{ KvellTestMove.idOf('Riley') }, check.get('leftOut'), 'left out, and holding Kvell Admin still; Morgan never did');
        Boolean namesRiley = false;
        for (Object person : (List<Object>) page.get('people')) if (((Map<String, Object>) person).get('Name') == 'Riley Example') namesRiley = true;
        Assert.isTrue(namesRiley, 'everyone it speaks of has a name');
        endTest();
    }

    // Looking at dashboards and reports is only said, by whoever made the move, and kept with when.
    @IsTest
    static void lookingAtDashboardsIsSaidAndKept() {
        KvellTestMove.meet();
        KvellTestMove.ok(KvellTestMove.sent(KvellTestMove.doing('sayLooked')), 'said');
        Map<String, Object> looked = (Map<String, Object>) ((Map<String, Object>) KvellTestMove.page().get('salesforce')).get('looked');
        Assert.areEqual(KvellTestMove.idOf('Riley'), looked.get('by'), 'by whom');
        Assert.isNotNull(looked.get('at'), 'and when');
    }

    // The page stays 14 days more, for the same person, and then what is left is People and access's to say.
    @IsTest
    static void thePageStaysTwoWeeksMore() {
        KvellTestMove.meet();
        KvellAccessNow.atInTest = Datetime.now().addDays(13);
        Assert.areEqual('moved', KvellTestMove.page().get('stage'), 'still there');
        KvellAccessNow.atInTest = Datetime.now().addDays(15);
        try {
            KvellTestMove.page();
            Assert.fail('it is still there');
        } catch (AuraHandledException e) {
            Assert.areEqual('There\'s no move here for you to look at.', e.getMessage(), 'gone');
        }
        Assert.isFalse(KvellMove.left().isEmpty(), 'what is left is still known');
    }
}
