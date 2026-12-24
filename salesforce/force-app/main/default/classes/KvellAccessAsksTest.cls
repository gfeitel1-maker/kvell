/**
 * What must ask who may, once a center is moved over to People and access (docs/engineering/access-salesforce.md, "What must
 * ask, once moved over"): the calls that read or answer. A location needs both, Salesforce's own sharing and the access
 * question, so each is taken away without the other here. Maple and Birch are under one division, Cedar on its own. Dana is in
 * charge of the division, Blake is let in to Birch, Sam to nothing, and Casey is a super admin, which opens nothing. A center
 * not moved over is today's, for two small queries. Every name is invented.
 */
@IsTest
private class KvellAccessAsksTest {
    private static final Date MONDAY = Date.newInstance(2026, 12, 7);
    private static final String DIVISION = 'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1';
    private static final String FILE = 'file:made-up';
    private static final String NOT_THERE = 'That location isn\'t available. Please reload the page.';
    private static final String NOT_SENT = 'Nothing was sent: some of those messages are no longer available. Please reload the page.';

    private static Map<String, Id> places = new Map<String, Id>();
    private static Map<String, User> people = new Map<String, User>();

    /** Not moved over yet: each test does that itself. */
    @TestSetup
    static void threeLocationsAndFourPeople() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Dana', 'Blake', 'Sam', 'Casey' }) KvellTestAccess.person(first, new List<String>{ 'Kvell_Admin' }, null);
        }
        Map<String, String> words = new Map<String, String>{ 'Maple' => 'campus', 'Birch' => 'site', 'Cedar' => 'wing' };
        List<Kvell_Center__c> named = new List<Kvell_Center__c>();
        List<Kvell_Teacher__c> teachers = new List<Kvell_Teacher__c>();
        for (String place : new List<String>{ 'Maple', 'Birch', 'Cedar' }) {
            Id made = KvellTestLocations.forPeopleChosen(place + ' Example', KvellTestAccess.ZONE);
            named.add(new Kvell_Center__c(Id = made, Words__c = JSON.serialize(new Map<String, String>{ 'location' => words.get(place) })));
            teachers.add(new Kvell_Teacher__c(Center__c = made, Name = 'Ana ' + place, Role__c = 'Lead', Active__c = true));
        }
        update named;
        insert teachers;
        List<Kvell_Message__c> messages = new List<Kvell_Message__c>();
        for (Kvell_Teacher__c t : teachers) {
            messages.add(new Kvell_Message__c(Teacher__c = t.Id, Date__c = MONDAY, Status__c = 'Draft', Channel__c = 'Copy', Body__c = 'Hello', Kind__c = 'New'));
        }
        insert messages;
    }

    private static void meet() {
        places = KvellTestAccess.locations();
        people = KvellTestAccess.people();
    }

    private static Map<String, Object> usual() {
        return access(new List<Object>{ KvellTestAccess.letIn(places.get('Birch'), people.get('Blake').Id, KvellTestAccess.day(-30), KvellTestAccess.day(30)) });
    }

    /** The three locations and four people, Dana in charge of the division, and these let-ins. */
    private static Map<String, Object> access(List<Object> letIns) {
        List<Object> users = new List<Object>();
        for (String first : people.keySet()) users.add(KvellTestAccess.user(people.get(first).Id, first == 'Casey'));
        return KvellTestAccess.center(new List<Object>{
            KvellTestAccess.part(DIVISION, null), KvellTestAccess.part(places.get('Maple'), DIVISION), KvellTestAccess.part(places.get('Birch'), DIVISION), KvellTestAccess.part(places.get('Cedar'), null)
        }, users, new List<Object>{ KvellTestAccess.position(DIVISION, people.get('Dana').Id, KvellTestAccess.day(-30), null) }, letIns);
    }

    /** Moved over, the queue owning all three, and Salesforce's shares matched to the question. */
    private static void moveOver() {
        meet();
        KvellTestAccess.moveOver(usual());
        List<Kvell_Center__c> all = [SELECT Id FROM Kvell_Center__c];
        update all;
        KvellTestAccess.run(false);
    }

    /** Salesforce shows this person the location, whatever the question says. */
    private static void share(String place, String first) {
        insert new Kvell_Center__Share(ParentId = places.get(place), UserOrGroupId = people.get(first).Id, RowCause = 'Chosen__c', AccessLevel = 'Edit');
    }

    /** Saves something of a person's account, apart from the records a test has saved, as Salesforce asks. */
    private static void account(SObject row, String operation) {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            KvellTestAccess.plainly(operation, row);
        }
        KvellAccessStore.forget(); // as a new transaction would find it
    }

    private static void freeze(String first, Boolean isFrozen) {
        Id person = people.get(first).Id;
        UserLogin login = [SELECT Id FROM UserLogin WHERE UserId = :person];
        login.IsFrozen = isFrozen;
        account(login, 'update');
    }

    /** What the question itself answers this person: how many parts they open, whether they may erase, whether they count. */
    private static String asked(String first) {
        String told;
        System.runAs(people.get(first)) {
            told = 'opens ' + KvellAccessStore.opens().size() + ', erase ' + KvellAccessStore.may(new Map<String, Object>{ 'do' => 'erase' }) + ', counts ' + KvellAccessStore.counts();
        }
        return told;
    }

    private static Map<String, Object> opening(String place) {
        return new Map<String, Object>{ 'do' => 'open', 'part' => (String) places.get(place) };
    }

    private static Map<String, Object> loadedBy(String first, Id location) {
        Map<String, Object> loaded;
        System.runAs(people.get(first)) {
            loaded = KvellController.loadCenter(MONDAY, MONDAY, location, null);
        }
        return loaded;
    }

    /** The locations a load names, by the first word of their name, in its order. */
    private static String placesIn(Map<String, Object> loaded) {
        List<String> found = new List<String>();
        for (Map<String, Object> l : (List<Map<String, Object>>) loaded.get('locations')) found.add(((String) l.get('name')).substringBefore(' '));
        return String.join(found, ' ');
    }

    /** What a load says first, without its records: the locations' first words, whether there are some they can't open, and whether they may erase. */
    private static String toldTo(String first) {
        String told;
        System.runAs(people.get(first)) {
            List<Kvell_Center__c> all = KvellLocations.all();
            List<String> names = new List<String>();
            for (Kvell_Center__c c : all) names.add(c.Name.substringBefore(' '));
            told = String.join(names, ' ') + (KvellLocations.noneToOpen(all) ? 'none to open' : '') + (KvellAccess.canErase() ? ', may erase' : '');
        }
        return told;
    }

    private static Integer recordsIn(Map<String, Object> loaded) {
        Integer n = 0;
        for (List<SObject> kind : ((Map<String, List<SObject>>) loaded.get('records')).values()) n += kind.size();
        return n;
    }

    private static Id messageAt(String place) {
        Id location = places.get(place);
        return [SELECT Id FROM Kvell_Message__c WHERE Teacher__r.Center__c = :location].Id;
    }

    /** What one call is refused with as this person, or null when it answers. Kvell's words are read afresh. */
    private static String refusalOf(String call, String first, Id location) {
        KvellAnswers.at(null);
        KvellAnswers.forgetWords();
        String said;
        System.runAs(people.get(first)) {
            try {
                if (call == 'who') KvellAccess.whoCanOpen(location);
                else if (call == 'history') KvellController.loadHistory(KvellTestAccess.day(0), null, location);
                else if (call == 'part') KvellFile.readPart(location, 'teachers', null);
                else if (call == 'link') KvellFormLink.readLink(location);
                else if (call == 'newLink') KvellFormLink.replaceLink(location);
                else Assert.fail('no such call: ' + call);
            } catch (AuraHandledException e) {
                said = e.getMessage();
            }
        }
        return said;
    }

    private static String sendRefusal(String first, List<Id> ids) {
        KvellAnswers.at(null);
        KvellAnswers.forgetWords();
        String said;
        System.runAs(people.get(first)) {
            try {
                KvellController.sendMessages(ids, 'Sent a message');
            } catch (AuraHandledException e) {
                said = e.getMessage();
            }
        }
        return said;
    }

    private static Integer changesSeen(String first, Id location) {
        String since = JSON.serialize(Datetime.now().addHours(-1)).replace('"', '');
        Integer n;
        System.runAs(people.get(first)) {
            n = ((List<Map<String, Object>>) KvellController.changesSince(since, location).get('entries')).size();
        }
        return n;
    }

    private static Map<String, Object> soFar(String first) {
        // Past the first page, so what Salesforce saved in the same second isn't looked at.
        String after = Kvell_Change__c.SObjectType.getDescribe().getKeyPrefix() + '000000000000';
        Map<String, Object> found;
        System.runAs(people.get(first)) {
            found = KvellFile.soFar(FILE, after);
        }
        return found;
    }

    private static String wordAt(String first, Id location) {
        KvellAnswers.at(location);
        KvellAnswers.forgetWords();
        String word;
        System.runAs(people.get(first)) {
            word = KvellAnswers.word('location', 'location');
        }
        return word;
    }

    // ---------- the question itself ----------

    // Whoever is signed in is asked about, on records read once a transaction.
    @IsTest
    static void whoeverIsSignedInIsAskedAboutOnRecordsReadOnce() {
        moveOver();
        KvellAccessStore.forget();
        Integer before = Limits.getQueries();
        System.runAs(people.get('Dana')) {
            Assert.areEqual('yes', KvellAccessStore.may(opening('Maple')), 'in charge of what it is under');
            Assert.areEqual('no', KvellAccessStore.may(opening('Cedar')), 'on its own');
            Assert.areEqual('no', KvellAccessStore.may(new Map<String, Object>{ 'do' => 'erase' }), 'no super admin');
            Assert.areEqual(new Set<String>{ DIVISION, (String) places.get('Maple'), (String) places.get('Birch') }, KvellAccessStore.opens(), 'every part at once');
        }
        System.runAs(people.get('Blake')) {
            Assert.areEqual('no', KvellAccessStore.may(opening('Maple')), 'not let in there');
            Assert.areEqual('yes', KvellAccessStore.may(opening('Birch')), 'let in');
        }
        System.runAs(people.get('Casey')) {
            Assert.areEqual('yes', KvellAccessStore.may(new Map<String, Object>{ 'do' => 'erase' }), 'a super admin');
            Assert.areEqual('no', KvellAccessStore.may(opening('Birch')), 'who opens nothing by being one');
            Assert.isTrue(KvellAccessStore.counts(), 'and is a user');
        }
        Assert.areEqual(7, Limits.getQueries() - before, 'one read for them all, and two for each of the three: whether they hold Kvell Admin, and are frozen');
        Assert.isFalse(KvellAccessStore.counts(), 'whoever runs this test is no user there');
    }

    // Under the lock the question is asked of what is locked, and after a save of what was saved.
    @IsTest
    static void aLockAndASaveAreEachFollowedByAFreshRead() {
        moveOver();
        System.runAs(people.get('Blake')) {
            Assert.areEqual('yes', KvellAccessStore.may(opening('Birch')), 'let in');
            Map<String, Object> center = KvellAccessStore.lock();
            Integer before = Limits.getQueries();
            Assert.areEqual('yes', KvellAccessStore.may(opening('Birch')), 'still');
            Assert.areEqual('yes', KvellAccessStore.may(opening('Birch')), 'and again');
            Assert.areEqual(3, Limits.getQueries() - before, 'read once more under the lock, and whether he is turned off');
            center.put('letIns', new List<Object>());
            Assert.areEqual('yes', KvellAccessStore.may(opening('Birch')), 'what a change is doing to its own copy isn\'t saved yet');
            center.put('record', new List<Object>{ new Map<String, Object>{ 'At' => '2026-12-23T19:04:00.000Z', 'By' => (String) people.get('Blake').Id, 'What' => 'ended' } });
            KvellAccessStore.save(center);
            Assert.areEqual('no', KvellAccessStore.may(opening('Birch')), 'no longer let in');
        }
    }

    // Someone frozen while signed in is refused everything, though Salesforce still shows it, and nobody else is.
    @IsTest
    static void whoeverIsFrozenIsRefusedWhileStillSignedIn() {
        moveOver();
        Id maple = messageAt('Maple');
        Test.startTest(); // its own count of queries
        freeze('Dana', true);
        Assert.areEqual(new Set<String>{ 'Maple', 'Birch' }, KvellTestAccess.seen(people.get('Dana')), 'Salesforce shows them');
        Assert.areEqual('none to open', toldTo('Dana'), 'Kvell doesn\'t');
        Assert.areEqual(NOT_SENT, sendRefusal('Dana', new List<Id>{ maple }), 'nor sends');
        Assert.areEqual('Draft', [SELECT Status__c FROM Kvell_Message__c WHERE Id = :maple].Status__c, 'nothing was sent');
        Assert.areEqual('Birch', toldTo('Blake'), 'nobody else is');
        freeze('Dana', false);
        Assert.areEqual('Birch Maple', toldTo('Dana'), 'and she is back');
        Test.stopTest();
    }

    // Someone whose Kvell Admin was taken away counts for nothing, a super admin too, whatever else lets them in; one a group gives counts.
    @IsTest
    static void withoutKvellAdminNobodyCounts() {
        moveOver();
        Assert.areEqual('opens 3, erase no, counts true', asked('Dana'), 'with it');
        Assert.areEqual('opens 0, erase yes, counts true', asked('Casey'), 'a super admin with it');
        for (String first : new List<String>{ 'Dana', 'Casey' }) {
            Id person = people.get(first).Id;
            PermissionSetAssignment held = [SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :person AND PermissionSet.Name = 'Kvell_Admin'];
            account(held, 'delete');
            Assert.areEqual('opens 0, erase no, counts false', asked(first), first + ' without it');
        }
        System.runAs(new User(Id = UserInfo.getUserId())) {
            PermissionSetGroup g = new PermissionSetGroup(DeveloperName = 'Kvell_Example', MasterLabel = 'Kvell Example');
            insert g;
            insert new PermissionSetGroupComponent(PermissionSetGroupId = g.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'].Id);
            Test.calculatePermissionSetGroup(g.Id);
            insert new PermissionSetAssignment(AssigneeId = people.get('Dana').Id, PermissionSetGroupId = g.Id);
        }
        KvellAccessStore.forget();
        Assert.areEqual('opens 3, erase no, counts true', asked('Dana'), 'through a group');
    }

    // ---------- which locations ----------

    // A load gives each person only what they open, and says so when that is nothing; Erase is a super admin's.
    @IsTest
    static void aLoadGivesOnlyWhatEachPersonOpens() {
        moveOver();
        Test.startTest(); // a load is most of the queries one transaction may take
        Map<String, Object> dana = loadedBy('Dana', places.get('Cedar'));
        Assert.areEqual('Birch Maple', placesIn(dana), 'both under the division, by name');
        Assert.areEqual(places.get('Birch'), dana.get('location'), 'the first of them: one that isn\'t hers is as if it weren\'t there');
        Assert.areEqual(false, dana.get('noneToOpen'), 'there are some');
        Assert.areEqual(false, dana.get('canErase'), 'no super admin');
        Assert.isTrue(recordsIn(dana) > 0, 'and what is there');
        Map<String, Object> casey = loadedBy('Casey', places.get('Maple'));
        Test.stopTest();
        Assert.areEqual('', placesIn(casey), 'a super admin opens none');
        Assert.isNull(casey.get('location'), 'and is given none');
        Assert.areEqual(0, recordsIn(casey), 'and nothing of any');
        Assert.areEqual(true, casey.get('noneToOpen'), 'but is told there are some');
        Assert.areEqual(true, casey.get('canErase'), 'and may erase');
        Assert.areEqual('Birch', toldTo('Blake'), 'the one he is let in to');
        Assert.areEqual('none to open', toldTo('Sam'), 'let in to none');
    }

    // A share the question doesn't answer for opens nothing, and nor does the question where Salesforce shows nothing.
    @IsTest
    static void aLocationNeedsBothSalesforceAndTheQuestion() {
        moveOver();
        share('Cedar', 'Sam');
        Assert.areEqual(new Set<String>{ 'Cedar' }, KvellTestAccess.seen(people.get('Sam')), 'Salesforce shows it');
        Map<String, Object> sam = loadedBy('Sam', places.get('Cedar'));
        Assert.areEqual('', placesIn(sam), 'Kvell doesn\'t');
        Assert.areEqual(0, recordsIn(sam), 'nor anything there');
        Id blake = people.get('Blake').Id;
        delete [SELECT Id FROM Kvell_Center__Share WHERE UserOrGroupId = :blake];
        System.runAs(people.get('Blake')) {
            Assert.areEqual('yes', KvellAccessStore.may(opening('Birch')), 'the question opens it');
        }
        Assert.areEqual('none to open', toldTo('Blake'), 'Salesforce doesn\'t show it');
    }

    // Records that can't be read, or that give no day, open nothing to anyone.
    @IsTest
    static void withNothingToReadOrNoDayNothingOpens() {
        moveOver();
        Map<String, Object> nowhere = usual();
        nowhere.put('zone', 'Nowhere/Example');
        for (String text : new List<String>{ 'Maple', JSON.serialize(nowhere) }) {
            KvellTestAccess.keepText(text);
            for (String first : new List<String>{ 'Dana', 'Casey' }) Assert.areEqual('none to open', toldTo(first), first + ', and nothing to erase: ' + text.left(20));
            Assert.isTrue(KvellLocations.openTo(new Set<Id>{ people.get('Dana').Id }).isEmpty(), 'nor for an email: ' + text.left(20));
        }
    }

    // With no location at all, a user who counts is asked to set up the first; anyone else has nothing to open.
    @IsTest
    static void withNoLocationOnlyAUserMaySetUpTheFirst() {
        meet();
        delete [SELECT Id FROM Kvell_Teacher__c];
        delete [SELECT Id FROM Kvell_Center__c];
        Assert.areEqual('', toldTo('Sam'), 'today, anyone may');
        Map<String, Object> center = KvellTestAccess.center(new List<Object>(), new List<Object>{ KvellTestAccess.user(people.get('Casey').Id, true) }, new List<Object>(), new List<Object>());
        KvellTestAccess.moveOver(center);
        Assert.areEqual(', may erase', toldTo('Casey'), 'a user');
        Assert.areEqual('none to open', toldTo('Sam'), 'no user');
        center.put('zone', 'Nowhere/Example');
        KvellTestAccess.keep(center);
        Assert.areEqual('none to open', toldTo('Casey'), 'a user, but no day');
    }

    // About people who aren't signed in, the question alone answers, and nobody turned off opens anything.
    @IsTest
    static void whatPeopleOpenIsTheQuestionsAnswerWithNobodyTurnedOff() {
        moveOver();
        Id dana = people.get('Dana').Id;
        Id blake = people.get('Blake').Id;
        share('Cedar', 'Sam');
        delete [SELECT Id FROM Kvell_Center__Share WHERE UserOrGroupId = :dana];
        Assert.areEqual(new Set<Id>{ places.get('Maple'), places.get('Birch') }, KvellLocations.openTo(new Set<Id>{ dana }), 'with no share of hers');
        Assert.areEqual(new Set<Id>{ places.get('Birch') }, KvellLocations.openTo(new Set<Id>{ dana, blake }), 'what both open');
        Assert.isTrue(KvellLocations.openTo(new Set<Id>{ people.get('Sam').Id }).isEmpty(), 'a share alone');
        Assert.isTrue(KvellLocations.openTo(new Set<Id>{ people.get('Casey').Id }).isEmpty(), 'a super admin');
        Assert.isTrue(KvellLocations.openTo(new Set<Id>()).isEmpty(), 'nobody');
        UserLogin login = [SELECT Id FROM UserLogin WHERE UserId = :dana];
        login.IsFrozen = true;
        account(login, 'update');
        Assert.isTrue(KvellLocations.openTo(new Set<Id>{ dana }).isEmpty(), 'frozen');
        Assert.areEqual(new Set<Id>{ places.get('Birch') }, KvellLocations.openTo(new Set<Id>{ blake }), 'and nobody else is');
    }

    // ---------- the calls ----------

    // Who can open a location is told in People and access from then on, whoever asks and whatever they ask about.
    @IsTest
    static void whoCanOpenIsToldInPeopleAndAccess() {
        moveOver();
        for (String first : new List<String>{ 'Dana', 'Sam', 'Casey' }) {
            for (Id location : new List<Id>{ places.get('Maple'), places.get('Cedar'), null }) {
                Assert.areEqual('That\'s in People and access now.', refusalOf('who', first, location), first + ' about ' + location);
            }
        }
    }

    // Someone let in reads it all; let in no more, with Salesforce's share still there, they get nothing of it from any call.
    @IsTest
    static void everyReadStopsWithTheQuestionThoughTheShareIsStillThere() {
        moveOver();
        Id birch = places.get('Birch');
        System.runAs(people.get('Blake')) {
            insert new Kvell_Change__c(Center__c = birch, Label__c = 'Opened a file', Area__c = 'Setup', Action__c = 'Added', Group__c = FILE, Records__c = '[{"from":"r1","id":"made-up"}]');
        }
        KvellFormLink.siteForTest = 'https://made-up-center.example.invalid/timeoff';
        Assert.areEqual(1, changesSeen('Blake', birch), 'the change');
        Assert.areEqual(1, changesSeen('Blake', null), 'and with no location named');
        Assert.areEqual(birch, soFar('Blake')?.get('location'), 'what he brought in');
        for (String call : new List<String>{ 'history', 'part', 'link' }) Assert.isNull(refusalOf(call, 'Blake', birch), call + ' answers');

        KvellTestAccess.keep(access(new List<Object>()));
        Assert.areEqual(new Set<String>{ 'Birch' }, KvellTestAccess.seen(people.get('Blake')), 'Salesforce still shows it');
        Assert.areEqual(0, changesSeen('Blake', birch), 'no change');
        Assert.areEqual(0, changesSeen('Blake', null), 'nor with none named');
        Assert.isNull(soFar('Blake'), 'nor what he brought in');
        for (String call : new List<String>{ 'history', 'part', 'link', 'newLink' }) Assert.areEqual(NOT_THERE, refusalOf(call, 'Blake', birch), call);
        Assert.areEqual(NOT_SENT, sendRefusal('Blake', new List<Id>{ messageAt('Birch') }), 'nor is anything sent');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Form_Link__c], 'and no link was made');
        Assert.areEqual(1, changesSeen('Dana', birch), 'Dana still opens it');
    }

    // Every message's location is asked first: one at a location they can't open stops them all, as does one that is none.
    @IsTest
    static void aMessageIsSentOnlyWhereTheQuestionOpens() {
        moveOver();
        share('Cedar', 'Dana');
        Id maple = messageAt('Maple');
        Id cedar = messageAt('Cedar');
        Id gone = messageAt('Birch');
        delete new Kvell_Message__c(Id = gone);
        Map<String, List<Id>> refused = new Map<String, List<Id>>{
            'none given' => null, 'an empty list' => new List<Id>(), 'one that is empty' => new List<Id>{ maple, null },
            'one at Cedar' => new List<Id>{ cedar }, 'one at Cedar among hers' => new List<Id>{ maple, cedar },
            'one that is a location' => new List<Id>{ maple, places.get('Maple') }, 'one that is a person' => new List<Id>{ people.get('Dana').Id }
        };
        for (String what : refused.keySet()) Assert.areEqual(NOT_SENT, sendRefusal('Dana', refused.get(what)), what);
        Assert.areEqual(NOT_SENT, sendRefusal('Dana', new List<Id>{ gone }), 'one deleted');
        Assert.areEqual(NOT_SENT, sendRefusal('Casey', new List<Id>{ maple }), 'a super admin');
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Message__c WHERE Status__c = 'Draft'], 'nothing was sent');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c], 'nor written in the history');
        Assert.isNull(sendRefusal('Dana', new List<Id>{ maple, maple }), 'hers goes');
        Assert.areEqual('Sent', [SELECT Status__c FROM Kvell_Message__c WHERE Id = :maple].Status__c, 'sent');
    }

    // Access taken away while a send waits for the messages or the teachers stops it: an email can't be called back.
    @IsTest
    static void aSendAsksAgainOnceItHoldsTheMessages() {
        moveOver();
        Id birch = messageAt('Birch');
        System.runAs(people.get('Blake')) {
            Assert.areEqual('yes', KvellAccessStore.may(opening('Birch')), 'let in as the send begins');
        }
        KvellTestAccess.keepMeanwhile(access(new List<Object>()));
        System.runAs(people.get('Blake')) {
            Assert.areEqual('yes', KvellAccessStore.may(opening('Birch')), 'which the send still remembers');
        }
        Assert.areEqual(NOT_SENT, sendRefusal('Blake', new List<Id>{ birch }), 'asked again');
        Assert.areEqual('Draft', [SELECT Status__c FROM Kvell_Message__c WHERE Id = :birch].Status__c, 'nothing was sent');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c], 'nor written in the history');
    }

    // A location's own words are only for those the question opens it to.
    @IsTest
    static void onlyTheWordsOfALocationTheyOpenAreUsed() {
        moveOver();
        share('Cedar', 'Sam');
        share('Cedar', 'Blake');
        Assert.areEqual('campus', wordAt('Dana', places.get('Maple')), 'hers');
        Assert.areEqual('location', wordAt('Dana', null), 'with two, Kvell\'s own');
        Assert.areEqual('site', wordAt('Blake', null), 'the only one he opens, though Salesforce shows two');
        Assert.areEqual('location', wordAt('Blake', places.get('Cedar')), 'not one he doesn\'t open');
        Assert.areEqual('location', wordAt('Sam', null), 'nor the only one Salesforce shows');
        Assert.areEqual('location', wordAt('Casey', places.get('Maple')), 'nor a super admin\'s');
    }

    // The teacher form's link, through the same locations.
    @IsTest
    static void theFormLinkIsForWhoeverOpensTheLocation() {
        moveOver();
        share('Cedar', 'Sam');
        KvellFormLink.siteForTest = 'https://made-up-center.example.invalid/timeoff';
        Assert.isNull(refusalOf('newLink', 'Dana', places.get('Maple')), 'hers');
        for (String call : new List<String>{ 'link', 'newLink' }) {
            Assert.areEqual(NOT_THERE, refusalOf(call, 'Sam', places.get('Cedar')), 'a share alone: ' + call);
            Assert.areEqual(NOT_THERE, refusalOf(call, 'Casey', places.get('Maple')), 'a super admin: ' + call);
        }
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Form_Link__c], 'one made');
    }

    // The connector, through the same locations: a name it doesn't open is one that isn't there, and no other is named.
    @IsTest
    static void theConnectorAnswersOnlyWhatThePersonOpens() {
        moveOver();
        share('Cedar', 'Blake');
        share('Cedar', 'Sam');
        Test.startTest(); // its own count of queries
        Map<String, Object> blake = connector('Blake', 'center', null);
        Assert.areEqual(true, blake.get('ok'), String.valueOf(blake));
        Assert.areEqual(places.get('Birch'), blake.get('location'), 'the only one he opens');
        for (String what : new List<String>{ 'center', 'history' }) {
            Map<String, Object> cedar = connector('Blake', what, 'Cedar Example');
            Assert.areEqual('refused', cedar.get('kind'), what + ': ' + cedar);
            String said = (String) cedar.get('message');
            Assert.isTrue(said.startsWith('No site is called "Cedar Example" in Kvell.') && said.contains('Birch Example') && !said.contains('Maple'), said);
            Assert.areEqual(KvellLocations.NONE_TO_OPEN + ' Nothing was done.', connector('Sam', what, null).get('message'), 'a share alone: ' + what);
        }
        Test.stopTest();
    }

    private static Map<String, Object> connector(String first, String what, String location) {
        KvellAnswers.at(null);
        KvellAnswers.forgetWords();
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/kvell/v1/' + what;
        req.httpMethod = 'GET';
        req.params.putAll(new Map<String, String>{ 'from' => '2026-12-07', 'to' => '2026-12-07', 'day' => '2026-12-07' });
        if (location != null) req.params.put('location', location);
        Map<String, Object> found;
        System.runAs(people.get(first)) {
            found = KvellApi.handleGet(req);
        }
        return found;
    }

    // ---------- a center not moved over ----------

    // Every one of these answers as it does today, by Salesforce alone, for the two queries that find it isn't moved over.
    @IsTest
    static void aCenterNotMovedOverAnswersAsTodayForTwoQueries() {
        meet();
        share('Cedar', 'Sam');
        Test.startTest(); // a load is most of the queries one transaction may take
        KvellAccessStore.moved = false; // as if it had been asked already
        Integer before = Limits.getQueries();
        Map<String, Object> sam = loadedBy('Sam', null);
        Integer asToday = Limits.getQueries() - before;
        KvellAccessStore.moved = null;
        before = Limits.getQueries();
        Assert.areEqual(placesIn(sam), placesIn(loadedBy('Sam', null)), 'the same');
        Assert.areEqual(asToday + 2, Limits.getQueries() - before, 'two more');
        Test.stopTest();

        Assert.areEqual('Cedar Maple', placesIn(sam), 'the first location is every Kvell admin\'s, and Cedar is shared with Sam');
        Assert.areEqual(false, sam.get('noneToOpen'), 'there are some');
        Assert.areEqual(false, sam.get('canErase'), 'Erase is by the permission');
        Assert.isFalse(KvellLocations.isRefused(places.get('Birch')), 'the question refuses nothing');
        Assert.isFalse(KvellLocations.isRefused(null), 'not even none');
        Assert.areEqual(new Set<Id>{ places.get('Maple'), places.get('Cedar') }, KvellLocations.openTo(new Set<Id>{ people.get('Sam').Id }), 'by what Salesforce opens');
        KvellAccess.most = 2; // each person listed costs a query
        Assert.isNull(refusalOf('who', 'Sam', places.get('Cedar')), 'who can open it is told');
        Assert.areEqual('Choose a message to send.', sendRefusal('Sam', new List<Id>()), 'today\'s words');
        Assert.areEqual(NOT_SENT, sendRefusal('Sam', new List<Id>{ messageAt('Birch') }), 'and one he can\'t see');
        Assert.isNull(sendRefusal('Sam', new List<Id>{ messageAt('Cedar') }), 'his goes');
        Assert.areEqual('wing', wordAt('Sam', places.get('Cedar')), 'its words');
    }
}
