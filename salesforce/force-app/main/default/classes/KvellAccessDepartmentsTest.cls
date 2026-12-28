/**
 * Locations in a center moved over (KvellAccessDepartments, the KvellCenter trigger; docs/engineering/access-salesforce.md,
 * "Who owns a department"): owned by the empty queue, and added, restored and deleted by Kvell's door alone; and one in a
 * center not moved over, where nothing changes. The saves here are a system administrator's, in system mode, where no missing
 * permission can be what refuses them. Every name is invented.
 */
@IsTest
private class KvellAccessDepartmentsTest {
    private static final String ZONE = KvellTestAccess.ZONE;

    private static User madeDana() {
        User dana;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            dana = KvellTestAccess.person('Dana', new List<String>{ 'Kvell_Admin' }, null);
        }
        return dana;
    }

    private static Kvell_Center__c location(String name) {
        return new Kvell_Center__c(Name = name, Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0), Open_Weekdays__c = 'Monday', Time_Zone__c = ZONE);
    }

    /** Moves the center over, these locations each a part with nothing above it, and this person (null for nobody) let in to all of them. */
    private static void moveOver(List<Id> locations, Id person) {
        List<Object> parts = new List<Object>();
        List<Object> letIns = new List<Object>();
        for (Id location : locations) {
            parts.add(KvellTestAccess.part(location, null));
            if (person != null) letIns.add(KvellTestAccess.letIn(location, person, KvellTestAccess.day(-30), null));
        }
        List<Object> users = new List<Object>();
        if (person != null) users.add(KvellTestAccess.user(person, false));
        KvellTestAccess.moveOver(KvellTestAccess.center(parts, users, new List<Object>(), letIns));
    }

    private static Kvell_Center__c saved(Id location) {
        return [SELECT Name, OwnerId, Only_People_Chosen__c FROM Kvell_Center__c WHERE Id = :location];
    }

    private static void assertRefused(String operation, Kvell_Center__c location, String words, String what) {
        try {
            KvellTestAccess.plainly(operation, location);
            Assert.fail(what + ': the ' + operation + ' went through');
        } catch (DmlException e) {
            Assert.isTrue(e.getMessage().contains(words), what + ': ' + e.getMessage());
        }
    }

    /** Who owns each location, its box, and every share of it. */
    private static String kept() {
        return JSON.serialize(new List<Object>{
            [SELECT OwnerId, Only_People_Chosen__c FROM Kvell_Center__c ORDER BY Id],
            [SELECT ParentId, UserOrGroupId, RowCause, AccessLevel FROM Kvell_Center__Share ORDER BY Id]
        });
    }

    // ---------- a center not moved over ----------

    // An open location edited stays open, its owner, box and shares as they were, for the two small queries that ask.
    @IsTest
    static void inACenterNotMovedOverAnEditChangesNothingElse() {
        Id maple = KvellTestLocations.add('Maple Example', ZONE);
        Id birch = KvellTestLocations.forPeopleChosen('Birch Example', ZONE);
        update new Kvell_Center__c(Id = birch, OwnerId = madeDana().Id);
        Assert.isFalse(saved(maple).Only_People_Chosen__c, 'one is every admin\'s');
        Assert.isTrue(saved(birch).Only_People_Chosen__c, 'the other isn\'t');
        String before = kept();
        KvellAccessStore.moved = null; // as a new transaction would find it
        Integer queries = Limits.getQueries();
        update new Kvell_Center__c(Id = maple, Name = 'Maple Changed');
        Assert.areEqual(3, Limits.getQueries() - queries, 'today\'s one, and the two that ask');
        update new List<Kvell_Center__c>{ new Kvell_Center__c(Id = maple, Name = 'Maple Again'), new Kvell_Center__c(Id = birch, Name = 'Birch Again') };
        Assert.areEqual(4, Limits.getQueries() - queries, 'asked once a transaction');
        Assert.areEqual(before, kept(), 'owners, boxes and shares');
    }

    // Nothing that matches shares does anything there, whoever starts it.
    @IsTest
    static void inACenterNotMovedOverNoShareIsMatched() {
        Id maple = KvellTestLocations.add('Maple Example', ZONE);
        User dana = madeDana();
        insert new Kvell_Center__Share(ParentId = maple, UserOrGroupId = dana.Id, AccessLevel = 'Read');
        String before = kept();
        Integer jobs = KvellTestAccess.jobs();
        KvellAccessShares.match(new Set<Id>{ maple }, new Set<Id>{ dana.Id });
        KvellAccessShares.matchEverything();
        Assert.isFalse(KvellAccessShares.matchPiece(new Set<Id>{ maple }), 'a piece matches nothing');
        new KvellAccessHourly().execute(null);
        KvellTestAccess.run(true);
        new KvellAccessJob().execute(null, new List<String>{ maple });
        Assert.areEqual(jobs, KvellTestAccess.jobs(), 'no job is started');
        Assert.areEqual(before, kept(), 'and nothing is changed');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Access__c], 'nor is anything kept');
    }

    // ---------- a center moved over ----------

    // Until the move's tidying reaches it, a department keeps the owner and the box it had, whatever is sent and whoever saves it: its owner may have no share.
    @IsTest
    static void aDepartmentKeepsItsOwnerUntilItIsGivenToTheQueue() {
        Id maple = KvellTestLocations.add('Maple Example', ZONE);
        Id birch = KvellTestLocations.forPeopleChosen('Birch Example', ZONE);
        User dana = madeDana();
        update new Kvell_Center__c(Id = maple, OwnerId = dana.Id);
        moveOver(new List<Id>{ maple, birch }, dana.Id);
        System.runAs(dana) {
            update as user new Kvell_Center__c(Id = maple, Name = 'Maple Changed');
        }
        update new Kvell_Center__c(Id = maple, OwnerId = UserInfo.getUserId(), Only_People_Chosen__c = true);
        Assert.areEqual('Maple Changed', saved(maple).Name, 'its owner saves its settings');
        Assert.areEqual(dana.Id, saved(maple).OwnerId, 'and owns it still');
        Assert.isFalse(saved(maple).Only_People_Chosen__c, 'its box as it was');
        Assert.isTrue(KvellTestAccess.seen(dana).contains('Maple'), 'and Salesforce shows it to her');
        Assert.areEqual(new Set<Id>{ maple, birch }, new Set<Id>(KvellAccessDepartments.notGiven()), 'both are left to give');
        KvellTestAccess.giveToQueue(new Set<Id>{ maple });
        KvellTestAccess.giveToQueue(new Set<Id>{ maple }); // twice is the same
        Assert.areEqual(KvellTestAccess.queue(), saved(maple).OwnerId, 'given to the queue');
        Assert.isTrue(saved(maple).Only_People_Chosen__c, 'and kept to the people chosen');
        Assert.areEqual(new List<Id>{ birch }, KvellAccessDepartments.notGiven(), 'one is left');
    }

    // Once the queue owns it, it does whatever is sent, by hand too, and it stays kept to the people chosen.
    @IsTest
    static void theQueueOwnsEveryDepartmentWhateverIsSent() {
        Id maple = KvellTestLocations.add('Maple Example', ZONE);
        Id birch = KvellTestLocations.forPeopleChosen('Birch Example', ZONE);
        User dana = madeDana();
        moveOver(new List<Id>{ maple, birch }, null);
        KvellTestAccess.giveToQueue();
        KvellAccessShares.match(new Set<Id>{ maple, birch }, new Set<Id>()); // Maple was every admin's: that share goes
        Id queue = KvellTestAccess.queue();
        update new Kvell_Center__c(Id = maple, Name = 'Maple Changed');
        for (Kvell_Center__c sent : new List<Kvell_Center__c>{
            new Kvell_Center__c(Id = maple, OwnerId = dana.Id), new Kvell_Center__c(Id = maple, Only_People_Chosen__c = false), new Kvell_Center__c(Id = birch, OwnerId = dana.Id, Only_People_Chosen__c = false)
        }) {
            update sent;
            Assert.areEqual(queue, saved(sent.Id).OwnerId, 'the queue, after ' + sent);
            Assert.isTrue(saved(sent.Id).Only_People_Chosen__c, 'kept to the people chosen, after ' + sent);
        }
        Assert.areEqual('Maple Changed', saved(maple).Name, 'the rest of a save is saved');
        Assert.isTrue(KvellTestAccess.seen(dana).isEmpty(), 'made an owner by hand, they still see none');
    }

    // Where the queue isn't there, one can't be added, and any other save keeps the owner it had.
    @IsTest
    static void withoutTheQueueNoneIsAddedAndOwnersStay() {
        Id maple = KvellTestLocations.add('Maple Example', ZONE);
        User dana = madeDana();
        moveOver(new List<Id>{ maple }, null);
        Id owner = saved(maple).OwnerId;
        KvellAccessDepartments.queueName = 'Not_There';
        update new Kvell_Center__c(Id = maple, Name = 'Maple Changed', OwnerId = dana.Id, Only_People_Chosen__c = false);
        Assert.areEqual(owner, saved(maple).OwnerId, 'the owner it had');
        Assert.isFalse(saved(maple).Only_People_Chosen__c, 'its box as it was');
        Assert.isFalse(KvellAccessDepartments.giveToQueue(maple), 'nor can it be given to one that isn\'t there');
        Assert.areEqual('Maple Changed', saved(maple).Name, 'and saved');
        KvellDoor.adding = true;
        assertRefused('insert', location('Cedar Example'), KvellAccessDepartments.NOT_SET_UP, 'by the door');
    }

    // Made, restored or deleted outside Kvell, a department is refused.
    @IsTest
    static void oneIsAddedRestoredAndDeletedOnlyThroughKvell() {
        Id maple = KvellTestLocations.add('Maple Example', ZONE);
        Id cedar = KvellTestLocations.forPeopleChosen('Cedar Example', ZONE);
        delete new Kvell_Center__c(Id = cedar); // while it still may be
        moveOver(new List<Id>{ maple }, null);
        assertRefused('insert', location('Birch Example'), KvellAccessDepartments.ADD_IN_KVELL, 'a new one');
        assertRefused('undelete', new Kvell_Center__c(Id = cedar), KvellAccessDepartments.ADD_IN_KVELL, 'one deleted before');
        assertRefused('delete', new Kvell_Center__c(Id = maple), KvellAccessDepartments.REMOVE_IN_KVELL, 'one with a part, empty');
        Assert.areEqual(new Set<String>{ 'Maple' }, KvellTestAccess.locations().keySet(), 'nothing has changed');
    }

    // The door's own save is told from anyone else's: one at a time to add, that very one to remove, and never to restore.
    @IsTest
    static void theDoorAddsAndRemovesOne() {
        Id maple = KvellTestLocations.add('Maple Example', ZONE);
        Id birch = KvellTestLocations.forPeopleChosen('Birch Example', ZONE);
        moveOver(new List<Id>{ maple, birch }, null);
        KvellDoor.adding = true;
        Kvell_Center__c cedar = location('Cedar Example');
        insert cedar;
        Assert.areEqual(KvellTestAccess.queue(), saved(cedar.Id).OwnerId, 'the queue owns it');
        Assert.isTrue(saved(cedar.Id).Only_People_Chosen__c, 'kept to the people chosen');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Center__Share WHERE ParentId = :cedar.Id AND RowCause != 'Owner'], 'and shared with nobody');
        try {
            insert new List<Kvell_Center__c>{ location('Oak Example'), location('Elm Example') };
            Assert.fail('two at once');
        } catch (DmlException e) {
            Assert.isTrue(e.getMessage().contains(KvellAccessDepartments.ADD_IN_KVELL), e.getMessage());
        }
        KvellDoor.adding = false;
        KvellDoor.removing = maple;
        assertRefused('delete', new Kvell_Center__c(Id = birch), KvellAccessDepartments.REMOVE_IN_KVELL, 'another than the one it removes');
        Kvell_Room__c room = new Kvell_Room__c(Center__c = maple, Name = 'Toddlers 1', Active__c = true, Child_Count__c = 8);
        insert room;
        assertRefused('delete', new Kvell_Center__c(Id = maple), KvellLocations.IN_USE, 'one still in use');
        delete room;
        delete new Kvell_Center__c(Id = maple);
        KvellDoor.removing = null;
        KvellDoor.adding = true;
        assertRefused('undelete', new Kvell_Center__c(Id = maple), KvellAccessDepartments.ADD_IN_KVELL, 'the door restores none');
        Assert.areEqual(new Set<String>{ 'Birch', 'Cedar' }, KvellTestAccess.locations().keySet(), 'one gone, one added');
    }

    // A stray with no part can be cleared in Salesforce, only when it is empty and the records can say it has none.
    @IsTest
    static void aStrayWithNoPartCanBeCleared() {
        Id maple = KvellTestLocations.add('Maple Example', ZONE);
        Id stray = KvellTestLocations.forPeopleChosen('Stray Example', ZONE);
        Kvell_Room__c room = new Kvell_Room__c(Center__c = stray, Name = 'Toddlers 1', Active__c = true, Child_Count__c = 8);
        insert room;
        moveOver(new List<Id>{ maple }, null);
        String readable = [SELECT Body_1__c FROM Kvell_Access__c].Body_1__c;
        assertRefused('delete', new Kvell_Center__c(Id = stray), KvellLocations.IN_USE, 'one with a room');
        delete room;
        for (String text : new List<String>{ 'Maple', '{}', '{"parts":null}', '{"parts":{}}', '{"parts":[7]}', '{"parts":[{"Id":7}]}', '{"parts":[{"Id":"' + stray + '"}]}' }) {
            KvellTestAccess.keepText(text);
            assertRefused('delete', new Kvell_Center__c(Id = stray), KvellAccessDepartments.REMOVE_IN_KVELL, 'records ' + text);
        }
        KvellTestAccess.keepText(readable);
        delete new Kvell_Center__c(Id = stray);
        Assert.areEqual(new Set<String>{ 'Maple' }, KvellTestAccess.locations().keySet(), 'the stray is gone');
    }

    // Someone let in works normally in a department the queue owns, its own settings too, and it stays the queue's.
    @IsTest
    static void someoneLetInWorksInADepartmentTheQueueOwns() {
        Id maple = KvellTestLocations.add('Maple Example', ZONE);
        Id birch = KvellTestLocations.forPeopleChosen('Birch Example', ZONE);
        KvellTestLocations.fill(maple);
        KvellTestLocations.fill(birch);
        User dana = madeDana();
        moveOver(new List<Id>{ maple }, dana.Id);
        KvellTestAccess.giveToQueue();
        KvellAccessShares.match(new Set<Id>{ maple, birch }, new Set<Id>());
        Id queue = KvellTestAccess.queue();
        Assert.areEqual(queue, saved(maple).OwnerId, 'the queue owns it');
        Test.startTest(); // its own count of queries
        System.runAs(dana) {
            for (String o : KvellTestLocations.KINDS) Assert.areEqual(1, Database.countQuery('SELECT COUNT() FROM ' + o + ' WITH USER_MODE'), o + ': theirs, and not the other\'s');
            Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c WITH USER_MODE];
            ana.Name = 'Ana Changed';
            update as user ana;
            insert as user new Kvell_Room__c(Center__c = maple, Name = 'Toddlers 2', Active__c = true, Child_Count__c = 4);
            update as user new Kvell_Center__c(Id = maple, Name = 'Maple Changed');
            try {
                update as user new Kvell_Center__c(Id = birch, Name = 'Birch Changed');
                Assert.fail('the other one was changed');
            } catch (DmlException e) {
                Assert.areEqual(1, e.getNumDml(), 'Salesforce refuses it: ' + e.getMessage());
            }
        }
        Test.stopTest();
        Assert.areEqual('Maple Changed', saved(maple).Name, 'its settings are saved');
        Assert.areEqual(queue, saved(maple).OwnerId, 'and it is the queue\'s still');
        Assert.areEqual('Birch Example', saved(birch).Name, 'the other is as it was');
    }
}
