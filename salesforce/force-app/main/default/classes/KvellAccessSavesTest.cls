/**
 * What saves in a center moved over to People and access (docs/engineering/access-salesforce.md, "What must ask, once moved
 * over"): Kvell's door, erasing a person's details, and Kvell's email address. Maple and Birch are under one division, Cedar on
 * its own. Dana is in charge of the division, Blake is let in to Birch, Sam to nothing, and Casey is a super admin, which opens
 * nothing. Oak, the first location there was, came from a file of Dana's, and has a part only where a test gives it one.
 * No test here deletes a location: those that do are in KvellAccessRemovalsTest, which says why. Every name is invented.
 */
@IsTest
private class KvellAccessSavesTest {
    private static final String DIVISION = 'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1';
    private static final String FILE = 'file:made-up';
    private static final String BIRCH_MAIL = 'birch@example.invalid';
    private static final String NO_ACCESS = 'You don\'t have access to Kvell. Please ask whoever manages it at your center. Nothing was saved.';
    private static final String NOT_THERE = 'That location isn\'t available. Please reload the page. ';
    private static final String RELOAD = 'That didn\'t go through. Please reload the page and try again. Nothing was saved.';
    private static final String BUSY = 'Someone is changing access right now. Please try again in a moment. Nothing was saved.';
    private static final String IN_PEOPLE = 'That\'s in People and access now. Nothing was saved.';

    private static Map<String, Id> places = new Map<String, Id>();
    private static Map<String, User> people = new Map<String, User>();

    /** Not moved over yet: each test does that itself. */
    @TestSetup
    static void fourLocationsAndFourPeople() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Dana', 'Blake', 'Sam', 'Casey' }) KvellTestAccess.person(first, new List<String>{ 'Kvell_Admin' }, null);
        }
        people = KvellTestAccess.people();
        Id oak = made(send('Dana', null, FILE, new List<Object>{ adding('Oak Example') }));
        worked(send('Dana', oak, FILE, new List<Object>{ filling('Kvell_Special_Day__c', new Map<String, Object>{ 'Name' => 'Trip', 'Date__c' => '2026-12-08', 'Closed__c' => true }) }));
        for (String place : new List<String>{ 'Maple', 'Birch', 'Cedar' }) KvellTestLocations.forPeopleChosen(place + ' Example', KvellTestAccess.ZONE);
        update new Kvell_Center__c(Id = KvellTestAccess.locations().get('Birch'), Kvell_Email__c = BIRCH_MAIL);
    }

    private static void meet() {
        places = KvellTestAccess.locations();
        people = KvellTestAccess.people();
    }

    /** Three parts for three locations, and four people. */
    private static Map<String, Object> usual() {
        List<Object> users = new List<Object>();
        for (String first : people.keySet()) users.add(KvellTestAccess.user(people.get(first).Id, first == 'Casey'));
        return KvellTestAccess.center(new List<Object>{
            KvellTestAccess.part(DIVISION, null), KvellTestAccess.part(places.get('Maple'), DIVISION), KvellTestAccess.part(places.get('Birch'), DIVISION), KvellTestAccess.part(places.get('Cedar'), null)
        }, users, new List<Object>{ KvellTestAccess.position(DIVISION, people.get('Dana').Id, KvellTestAccess.day(-30), null) },
        new List<Object>{ KvellTestAccess.letIn(places.get('Birch'), people.get('Blake').Id, KvellTestAccess.day(-30), KvellTestAccess.day(30)) });
    }

    /** Moved over, the queue owning every location, and Salesforce's shares matched to the question. */
    private static void moveOver() {
        meet();
        KvellTestAccess.moveOver(usual());
        KvellTestAccess.giveToQueue();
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
    }

    // ---------- what a screen sends ----------

    private static Map<String, Object> sent(String first, Map<String, Object> change) {
        KvellAnswers.forgetWords();
        Map<String, Object> answer;
        System.runAs(people.get(first)) {
            answer = KvellController.applyChange(JSON.serialize(change));
        }
        return answer;
    }

    private static Map<String, Object> send(String first, Id location, String fileGroup, List<Object> steps) {
        return sent(first, new Map<String, Object>{
            'label' => 'A change', 'area' => 'Setup', 'action' => 'Changed', 'group' => fileGroup, 'location' => location, 'steps' => steps,
            'seen' => JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '')
        });
    }

    private static Map<String, Object> send(String first, String place, Object step) {
        return send(first, place == null ? null : places.get(place), null, new List<Object>{ step });
    }

    private static Map<String, Object> adding(String name) {
        return new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Center__c', 'ref' => 'c', 'name' => name, 'fields' => new Map<String, Object>{
            'Name' => name, 'Open_Time__c' => '07:00', 'Close_Time__c' => '18:00', 'Open_Weekdays__c' => 'Monday;Tuesday', 'Time_Zone__c' => 'America/Chicago'
        } };
    }

    private static Map<String, Object> filling(String o, Map<String, Object> fields) {
        return new Map<String, Object>{ 'op' => 'fill', 'o' => o, 'records' => new List<Object>{ new Map<String, Object>{ 'ref' => 'r', 'name' => 'One', 'fields' => fields } } };
    }

    private static Map<String, Object> removing(String place) {
        return new Map<String, Object>{ 'op' => 'removeLocation', 'o' => 'Kvell_Center__c', 'id' => places.get(place), 'name' => place + ' Example' };
    }

    /** The location's own fields changed. */
    private static Map<String, Object> changing(String place, Map<String, Object> fields) {
        return new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Center__c', 'id' => places.get(place), 'name' => place + ' Example', 'fields' => fields };
    }

    private static void worked(Map<String, Object> answer) {
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
    }

    private static Id made(Map<String, Object> answer) {
        worked(answer);
        return (Id) String.valueOf(((Map<String, Object>) answer.get('ids')).get('c'));
    }

    private static void refused(String words, Map<String, Object> answer, String what) {
        Assert.areEqual(words, answer.get('message'), what);
        Assert.areEqual('refused', answer.get('kind'), what);
    }

    // ---------- what is kept ----------

    private static String text() {
        return [SELECT Body_1__c FROM Kvell_Access__c].Body_1__c;
    }

    private static Map<String, Object> kept() {
        return (Map<String, Object>) JSON.deserializeUntyped(text());
    }

    private static List<Object> kept(String name) {
        return (List<Object>) kept().get(name);
    }

    /** The access record: what each change to access says of itself, in order. */
    private static List<Map<String, Object>> entries() {
        List<Map<String, Object>> found = new List<Map<String, Object>>();
        for (Kvell_Access_Entry__c e : [SELECT Body__c FROM Kvell_Access_Entry__c ORDER BY Seq__c]) found.add((Map<String, Object>) JSON.deserializeUntyped(e.Body__c));
        return found;
    }

    /** Records as text with their fields in one order, so two can be compared. */
    private static String said(Object value) {
        List<String> pieces = new List<String>();
        if (value instanceof List<Object>) {
            for (Object one : (List<Object>) value) pieces.add(said(one));
            return '[' + String.join(pieces, ', ') + ']';
        }
        if (value instanceof Map<String, Object>) {
            List<String> names = new List<String>(((Map<String, Object>) value).keySet());
            names.sort();
            for (String name : names) pieces.add(name + ': ' + said(((Map<String, Object>) value).get(name)));
            return '{' + String.join(pieces, ', ') + '}';
        }
        return value == null ? 'null' : String.valueOf(value);
    }

    /** Everything a change to access or to a location could touch, to hold that nothing was. */
    private static String everything() {
        return JSON.serialize(new List<Object>{
            text(), [SELECT Id FROM Kvell_Access_Entry__c ORDER BY Id], [SELECT Id, Name, OwnerId, Only_People_Chosen__c FROM Kvell_Center__c ORDER BY Id],
            [SELECT Id FROM Kvell_Center__Share ORDER BY Id], [SELECT Id FROM Kvell_Change__c ORDER BY Id]
        });
    }

    // ---------- adding a location ----------

    // ACCESS-69: It is the queue's, a part with nothing above it, open from today to whoever added it and to nobody else.
    @IsTest
    static void aLocationAddedIsOpenToWhoeverAddedItAlone() {
        moveOver();
        Integer parts = kept('parts').size();
        Integer letIns = kept('letIns').size();
        Test.startTest(); // its own count of queries
        Id elm = made(send('Blake', 'Birch', adding('Elm Example')));
        Test.stopTest();

        String blake = people.get('Blake').Id;
        Kvell_Center__c saved = [SELECT OwnerId, Only_People_Chosen__c FROM Kvell_Center__c WHERE Id = :elm];
        Assert.areEqual(KvellTestAccess.queue(), saved.OwnerId, 'the queue owns it');
        Assert.isTrue(saved.Only_People_Chosen__c, 'kept to the people chosen');
        Assert.areEqual(parts + 1, kept('parts').size(), 'one part more');
        Assert.areEqual(said(KvellTestAccess.part(elm, null)), said(kept('parts')[parts]), 'its own, last');
        Assert.areEqual(letIns + 1, kept('letIns').size(), 'one let-in more');
        Map<String, Object> letIn = (Map<String, Object>) kept('letIns')[letIns];
        String id = (String) letIn.get('Id');
        Assert.isTrue(Pattern.matches('[0-9a-f]{32}', id), 'an id of its own: ' + id);
        Assert.areEqual(
            said(new Map<String, Object>{ 'Id' => id, 'User' => blake, 'Part' => (String) elm, 'From' => KvellTestAccess.day(0), 'To' => null }), said(letIn), 'from today where the center is, with no last day'
        );

        List<Map<String, Object>> entries = entries();
        Assert.areEqual(1, entries.size(), 'one entry');
        String at = (String) entries[0].remove('At');
        Assert.isTrue(Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z', at), 'when: ' + at);
        Assert.areEqual(said(new Map<String, Object>{ 'By' => blake, 'What' => 'addedPart', 'Part' => (String) elm, 'LetIn' => id }), said(entries[0]), 'what it says');

        Set<String> shares = new Set<String>();
        for (String row : KvellTestAccess.shares()) if (row.startsWith('Elm ')) shares.add(row);
        Assert.areEqual(new Set<String>{ 'Elm Blake Chosen__c Edit' }, shares, 'Salesforce shows it to them alone');
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Change__c WHERE Center__c = :elm], 'and its history has begun');
        Assert.isFalse(KvellDoor.isAdding(), 'the door no longer says it is adding one');
    }

    // The rest of a file goes in after it, in saves of their own.
    @IsTest
    static void theRestOfAFileGoesInToTheLocationItAdded() {
        moveOver();
        Test.startTest(); // its own count of queries
        Id elm = made(send('Dana', places.get('Maple'), FILE, new List<Object>{ adding('Elm Example') }));
        worked(send('Dana', elm, FILE, new List<Object>{ filling('Kvell_Special_Day__c', new Map<String, Object>{ 'Name' => 'Trip', 'Date__c' => '2026-12-08', 'Closed__c' => true }) }));
        Test.stopTest();
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Special_Day__c WHERE Center__c = :elm], 'it is there');
        Assert.areEqual(1, entries().size(), 'only the location was a change to access');
    }

    // Refused by a later step, nothing of it is left, and the next one starts afresh.
    @IsTest
    static void anAdditionRefusedAfterwardsLeavesEverythingAsItWas() {
        moveOver();
        String before = everything();
        Test.startTest(); // its own count of queries
        refused('That change couldn\'t be made. Nothing was saved.', send('Blake', places.get('Birch'), null, new List<Object>{ adding('Elm Example'), new Map<String, Object>{ 'op' => 'odd' } }), 'a step that is none');
        Assert.areEqual(before, everything(), 'nothing is left of it');
        Assert.isFalse(KvellDoor.isAdding(), 'nor does the door say it is adding one');
        made(send('Blake', 'Birch', adding('Elm Example')));
        Test.stopTest();
        Assert.areEqual(1, entries().size(), 'the next is added');
        Assert.areEqual(5, kept('parts').size(), 'with its part');
    }

    // It is begun only by a user who counts, on a day that can be read, from a location they open.
    @IsTest
    static void onlyAUserWhoOpensALocationBeginsAnother() {
        moveOver();
        share('Cedar', 'Sam');
        String before = everything();
        Test.startTest(); // its own count of queries
        refused(NO_ACCESS, send('Sam', 'Cedar', adding('Elm Example')), 'let in to none, whatever Salesforce shows');
        refused(NO_ACCESS, send('Casey', null, adding('Elm Example')), 'a super admin who opens none');
        refused(RELOAD, send('Dana', 'Cedar', adding('Elm Example')), 'from one she doesn\'t open');
        refused(RELOAD, send('Dana', null, adding('Elm Example')), 'from none, with some there');
        Assert.areEqual(before, everything(), 'nothing is saved');

        Map<String, Object> center = usual();
        List<Object> users = new List<Object>();
        for (Object user : (List<Object>) center.get('users')) if (((Map<String, Object>) user).get('Id') != (String) people.get('Blake').Id) users.add(user);
        center.put('users', users);
        KvellTestAccess.keep(center);
        refused(NO_ACCESS, send('Blake', 'Birch', adding('Elm Example')), 'no user, though let in');
        center = usual();
        center.put('zone', 'Nowhere/Example');
        KvellTestAccess.keep(center);
        refused(NO_ACCESS, send('Blake', 'Birch', adding('Elm Example')), 'on no day that can be read');
        KvellTestAccess.keepText('Maple');
        refused(NO_ACCESS, send('Blake', 'Birch', adding('Elm Example')), 'records that can\'t be read');
        Test.stopTest();
    }

    // ---------- the lock, and records that aren't right ----------

    // While someone else changes access, a location is neither added nor removed.
    @IsTest
    static void addingAndRemovingALocationWaitForAccess() {
        moveOver();
        String before = everything();
        Test.startTest(); // its own count of queries
        KvellAccessStore.busyInTest = true;
        refused(BUSY, send('Dana', 'Maple', adding('Elm Example')), 'adding one');
        refused(BUSY, send('Dana', 'Maple', removing('Maple')), 'removing one');
        KvellAccessStore.busyInTest = false;
        Test.stopTest();
        Assert.areEqual(before, everything(), 'nothing is saved');
    }

    // Any other save doesn't wait for them.
    @IsTest
    static void aLocationsSettingsAreSavedWhileAccessIsChanged() {
        moveOver();
        Test.startTest(); // its own count of queries
        KvellAccessStore.busyInTest = true;
        worked(send('Dana', 'Maple', changing('Maple', new Map<String, Object>{ 'Name' => 'Maple Changed' })));
        KvellAccessStore.busyInTest = false;
        Test.stopTest();
        Assert.areEqual('Maple Changed', [SELECT Name FROM Kvell_Center__c WHERE Id = :places.get('Maple')].Name, 'its settings are saved');
        Assert.areEqual(0, entries().size(), 'and are no change to access');
    }

    // A list that is something else stops both, though the question can still be answered without it.
    @IsTest
    static void aListThatIsNoListStopsBoth() {
        moveOver();
        Map<String, Object> center = usual();
        center.put('requests', 'none');
        KvellTestAccess.keep(center);
        String before = everything();
        Test.startTest(); // its own count of queries
        refused(RELOAD, send('Dana', 'Maple', adding('Elm Example')), 'adding one');
        refused(RELOAD, send('Dana', 'Maple', removing('Maple')), 'removing one');
        Test.stopTest();
        Assert.areEqual(before, everything(), 'nothing is saved');
    }

    // ---------- removing a location ----------

    // One with another part under it stays, whole; what is in it is said first.
    @IsTest
    static void aLocationWithAPartUnderItIsNotRemoved() {
        moveOver();
        Map<String, Object> center = usual();
        ((List<Object>) center.get('parts')).add(KvellTestAccess.part('a group with no location', places.get('Birch')));
        KvellTestAccess.keep(center);
        String before = everything();
        Test.startTest(); // its own count of queries
        refused('Another department is under this one. Move it first. Nothing was saved.', send('Dana', 'Birch', removing('Birch')), 'an empty one');
        Assert.areEqual(before, everything(), 'it is all as it was');
        Assert.isFalse(KvellDoor.isRemoving(places.get('Birch')), 'nor does the door say it is removing it');
        insert new Kvell_Room__c(Center__c = places.get('Birch'), Name = 'Toddlers 1', Active__c = true, Child_Count__c = 8);
        refused(KvellLocations.IN_USE, send('Dana', 'Birch', removing('Birch')), 'one with a room');
        Test.stopTest();
    }

    // A refused removal never deletes the location first: Salesforce refuses to save one deleted and put back, even to someone it
    // shows it to (docs/engineering/access-salesforce.md, "A location deleted and put back").
    @IsTest
    static void aLocationWhoseRemovalIsRefusedCanStillBeSaved() {
        moveOver();
        Map<String, Object> center = usual();
        ((List<Object>) center.get('parts')).add(KvellTestAccess.part('a group with no location', places.get('Birch')));
        KvellTestAccess.keep(center);
        Test.startTest(); // its own count of queries
        refused('Another department is under this one. Move it first. Nothing was saved.', send('Dana', 'Birch', removing('Birch')), 'one with a part under it');
        worked(send('Dana', 'Birch', changing('Birch', new Map<String, Object>{ 'Name' => 'Birch Changed' })));
        center = usual();
        center.put('requests', 'none');
        KvellTestAccess.keep(center);
        refused(RELOAD, send('Dana', 'Maple', removing('Maple')), 'one with access that can\'t be read');
        KvellTestAccess.keep(usual());
        worked(send('Dana', 'Maple', changing('Maple', new Map<String, Object>{ 'Name' => 'Maple Changed' })));
        Test.stopTest();
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Center__c WHERE Name IN ('Birch Changed', 'Maple Changed')], 'both are saved');
    }

    // With a part under it, a big one is refused at the first of the calls it takes, and nothing is removed.
    @IsTest
    static void aBigLocationWithAPartUnderItIsRefusedAtTheFirstCall() {
        meet();
        Map<String, Object> center = usual();
        ((List<Object>) center.get('parts')).add(KvellTestAccess.part(places.get('Oak'), DIVISION));
        ((List<Object>) center.get('parts')).add(KvellTestAccess.part('a group with no location', places.get('Oak')));
        KvellTestAccess.moveOver(center);
        share('Maple', 'Dana');
        KvellLocations.MOST_AT_ONCE = 1;
        Test.startTest(); // its own count of queries
        refused('Another department is under this one. Move it first. Nothing was saved.', send('Dana', 'Oak', removing('Oak')), 'the first call');
        Test.stopTest();
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Special_Day__c WHERE Center__c = :places.get('Oak')], 'what is in it is there still');
    }

    // The only one a person opens isn't removed, whatever others there are, nor one they don't open.
    @IsTest
    static void onlyOneOfSeveralAPersonOpensIsRemoved() {
        moveOver();
        share('Cedar', 'Blake');
        String before = everything();
        Test.startTest(); // its own count of queries
        refused('You can\'t remove your only location.', send('Blake', 'Birch', removing('Birch')), 'though Salesforce shows him another');
        refused(NOT_THERE + 'Nothing was saved.', send('Blake', 'Cedar', removing('Cedar')), 'that other one');
        Test.stopTest();
        Assert.areEqual(before, everything(), 'nothing is removed');
    }

    /** Maple as a Kvell file opened by Dana left it: one line in its history, later than anything saved there. Ana has a card there and in Birch. */
    private static List<Kvell_Teacher__c> mapleFromAFile() {
        List<Kvell_Teacher__c> cards = new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = places.get('Maple'), Name = 'Ana Example', Role__c = 'Lead', Active__c = false, Employee_Number__c = '1'),
            new Kvell_Teacher__c(Center__c = places.get('Birch'), Name = 'Ana Example', Role__c = 'Lead', Active__c = false, Employee_Number__c = '2')
        };
        insert cards;
        Id line;
        System.runAs(people.get('Dana')) {
            line = KvellDoor.log(places.get('Maple'), '1 record from a Kvell file', 'Teachers', 'Added', FILE, new List<Map<String, Object>>(), null);
        }
        Test.setCreatedDate(line, Datetime.now().addMinutes(5));
        return cards;
    }

    /** These cards said to be one person's. */
    private static void join(List<Kvell_Teacher__c> cards) {
        List<Kvell_Person_Job__c> rows = new List<Kvell_Person_Job__c>();
        for (Kvell_Teacher__c card : cards) {
            rows.add(new Kvell_Person_Job__c(Person__c = 'p1', Job__c = String.valueOf(card.Id), By__c = String.valueOf(people.get('Dana').Id), At__c = '2026-12-01T15:00:00.000Z', Number__c = card.Employee_Number__c));
        }
        KvellTestAccess.past('insert', rows);
    }

    // DATA-73 FILE-10: someone joined there counts as a change, and nothing else here does.
    @IsTest
    static void someoneJoinedInALocationOpenedFromAFileCountsAsAChange() {
        moveOver();
        List<Kvell_Teacher__c> cards = mapleFromAFile();
        Test.startTest(); // its own count of queries: each look for a change since asks for every kind of record
        System.runAs(people.get('Dana')) {
            Assert.isTrue(KvellDoor.untouchedFromFile(places.get('Maple')), 'as the file left it');
        }
        join(cards);
        System.runAs(people.get('Dana')) {
            Assert.isFalse(KvellDoor.untouchedFromFile(places.get('Maple')), 'someone there is joined');
        }
        Test.stopTest();
    }

    // DATA-73 FILE-10: so the location stays, in the words for any that has teachers.
    @IsTest
    static void aLocationOpenedFromAFileWithSomeoneJoinedInItStays() {
        moveOver();
        join(mapleFromAFile());
        Test.startTest(); // its own count of queries
        Map<String, Object> answer = sent('Dana', new Map<String, Object>{
            'label' => 'Removed a location', 'area' => 'Setup', 'action' => 'Removed', 'location' => places.get('Maple'), 'steps' => new List<Object>{ removing('Maple') },
            'seen' => KvellAccessNow.written(Datetime.now().addMinutes(10))
        });
        Test.stopTest();
        refused(KvellLocations.IN_USE, answer, 'it stays');
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Person_Job__c], 'and so does who is joined');
    }

    // ---------- a person's details, at every job (DATA-81) ----------

    /** Ana's card changed at this place, read then. */
    private static Map<String, Object> card(String first, String place, Id teacherId, Map<String, Object> fields, String seen) {
        return sent(first, new Map<String, Object>{
            'label' => 'Changed a teacher', 'area' => 'Teachers', 'action' => 'Changed', 'location' => places.get(place), 'seen' => seen,
            'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Teacher__c', 'id' => teacherId, 'name' => 'Ana Example', 'fields' => fields } }
        });
    }

    // DATA-81: all of it in one save: another job changed since the read refuses it whole, naming who, whom and when.
    @IsTest
    static void detailsGoNowhereWhenAnotherJobWasChangedSince() {
        moveOver();
        List<Kvell_Teacher__c> cards = mapleFromAFile();
        join(cards);
        Integer lines = [SELECT COUNT() FROM Kvell_Change__c];
        String seen = KvellTestAccess.between();
        List<Kvell_Teacher__c> saved = [SELECT LastModifiedDate, LastModifiedById FROM Kvell_Teacher__c];
        System.runAs(people.get('Dana')) {
            for (Kvell_Teacher__c t : saved) Assert.isFalse(KvellDoor.savedSince(t, KvellDoor.parseSeen(seen)), 'saved before the read, so not changed since it');
        }
        Test.startTest(); // its own count of queries
        worked(card('Blake', 'Birch', cards[1].Id, new Map<String, Object>{ 'Role__c' => 'Float' }, KvellAccessNow.written(Datetime.now().addMinutes(1))));
        Map<String, Object> answer = card('Dana', 'Maple', cards[0].Id, new Map<String, Object>{ 'Email__c' => 'ana@example.invalid' }, seen);
        Test.stopTest();
        String said = (String) answer.get('message');
        Assert.areEqual('changed', answer.get('kind'), String.valueOf(answer));
        Assert.isTrue(said.startsWith('Blake changed Ana Example ') && said.endsWith(' since you opened it. Nothing was saved.'), said);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Teacher__c WHERE Email__c != null], 'neither card has it');
        Assert.areEqual(lines + 1, [SELECT COUNT() FROM Kvell_Change__c], 'Blake\'s own line and no other');
    }

    // DATA-81: the others' cards and lines are saved with it, and what a department says of itself stays there. That they are locked and saved all at once is held by salesforce/metadata.test.js.
    @IsTest
    static void detailsReachEveryJobInOneSaveAndSayNothingOfWhere() {
        moveOver();
        List<Kvell_Teacher__c> cards = mapleFromAFile();
        join(cards);
        Test.startTest(); // its own count of queries
        worked(card('Dana', 'Maple', cards[0].Id, new Map<String, Object>{ 'Name' => 'Ana Sample', 'Mobile__c' => '555-0143', 'Role__c' => 'Float' }, KvellAccessNow.written(Datetime.now().addMinutes(1))));
        Test.stopTest();
        Kvell_Teacher__c other = [SELECT Name, Mobile__c, Role__c, LastModifiedById FROM Kvell_Teacher__c WHERE Id = :cards[1].Id];
        Assert.areEqual('Ana Sample', other.Name, 'the name');
        Assert.areEqual('555-0143', other.Mobile__c, 'the mobile');
        Assert.areEqual('Lead', other.Role__c, 'a role is each department\'s own');
        Assert.areEqual(people.get('Dana').Id, other.LastModifiedById, 'saved as Dana');
        Id birch = places.get('Birch');
        Kvell_Change__c line = [SELECT Label__c, CreatedById, Records__c, From_File__c FROM Kvell_Change__c WHERE Center__c = :birch];
        Assert.areEqual('Name and mobile changed', line.Label__c, 'its line');
        Assert.areEqual(people.get('Dana').Id, line.CreatedById, 'hers');
        Assert.isFalse(line.Records__c.contains(String.valueOf(cards[0].Id)) || line.Records__c.contains(String.valueOf(places.get('Maple'))) || line.Records__c.contains('Role__c'), line.Records__c);
    }

    // ---------- who opens a location ----------

    // It is no longer changed on a location, by any way in, whoever asks.
    @IsTest
    static void whoOpensALocationIsChangedInPeopleAndAccess() {
        moveOver();
        String before = everything();
        Test.startTest(); // its own count of queries
        Map<String, Object> toEveryone = new Map<String, Object>{ 'op' => 'whoOpens', 'o' => 'Kvell_Center__c', 'id' => places.get('Birch'), 'name' => 'Birch Example', 'everyone' => true };
        refused(IN_PEOPLE, send('Blake', places.get('Birch'), null, new List<Object>{ changing('Birch', new Map<String, Object>{ 'Name' => 'Birch Changed' }), toEveryone }), 'after a step that was made');
        refused(IN_PEOPLE, send('Blake', 'Birch', toEveryone), 'someone who opens it');
        refused(NOT_THERE + 'Nothing was saved.', send('Casey', 'Birch', toEveryone), 'someone who doesn\'t');
        refused(IN_PEOPLE, send('Blake', 'Birch', changing('Birch', new Map<String, Object>{ 'OwnerId' => (String) people.get('Sam').Id })), 'its owner');
        refused(IN_PEOPLE, send('Blake', 'Birch', changing('Birch', new Map<String, Object>{ 'Only_People_Chosen__c' => false })), 'its box');
        try {
            KvellAccess.change(places.get('Birch'), toEveryone);
            Assert.fail('changed without the door');
        } catch (KvellDoor.RefusalException e) {
            Assert.areEqual(IN_PEOPLE, e.getMessage(), 'without the door');
        }
        Test.stopTest();
        Assert.areEqual(before, everything(), 'nothing is changed');
    }

    // ---------- a teacher's name, and Undo ----------

    // Whoever holds an ID number is named only at a location the person opens, whatever Salesforce shows them.
    @IsTest
    static void whoHoldsANumberIsNamedOnlyWhereThePersonOpens() {
        moveOver();
        share('Cedar', 'Dana');
        insert new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = places.get('Maple'), Name = 'Ana Maple', Role__c = 'Lead', Active__c = true, Employee_Number__c = '77'),
            new Kvell_Teacher__c(Center__c = places.get('Cedar'), Name = 'Ana Cedar', Role__c = 'Lead', Active__c = true, Employee_Number__c = '78')
        };
        Test.startTest(); // its own count of queries
        refused('Ana Maple already has ID number 77.', send('Dana', 'Birch', numbered('77')), 'at one she opens');
        refused('Another teacher already has ID number 78.', send('Dana', 'Birch', numbered('78')), 'at one she doesn\'t');
        Test.stopTest();
    }

    private static Map<String, Object> numbered(String idNumber) {
        return new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Teacher__c', 'ref' => 'c', 'name' => 'Ben Example', 'fields' => new Map<String, Object>{
            'Name' => 'Ben Example', 'Role__c' => 'Lead', 'Active__c' => true, 'Employee_Number__c' => idNumber
        } };
    }

    // ACCESS-57: A person undoes their own change while they open its location, and not once they don't.
    @IsTest
    static void aChangeIsUndoneOnlyWhereThePersonStillOpens() {
        moveOver();
        Test.startTest(); // its own count of queries
        Map<String, Object> done = send('Blake', 'Birch', changing('Birch', new Map<String, Object>{ 'Name' => 'Birch Changed' }));
        worked(done);
        Map<String, Object> undo = new Map<String, Object>{ 'undo' => done.get('entryId'), 'location' => places.get('Birch') };
        Map<String, Object> letInAgain = usual();
        Map<String, Object> letOut = usual();
        letOut.put('letIns', new List<Object>());
        KvellTestAccess.keep(letOut);
        Assert.isTrue(KvellTestAccess.seen(people.get('Blake')).contains('Birch'), 'Salesforce shows it still');
        refused(NOT_THERE + 'Nothing was undone.', sent('Blake', undo), 'let out');
        Assert.areEqual('Birch Changed', [SELECT Name FROM Kvell_Center__c WHERE Id = :places.get('Birch')].Name, 'as it was changed');
        KvellTestAccess.keep(letInAgain);
        worked(sent('Blake', undo));
        Test.stopTest();
        Assert.areEqual('Birch Example', [SELECT Name FROM Kvell_Center__c WHERE Id = :places.get('Birch')].Name, 'put back');
    }

    // ---------- erasing ----------

    private static Id formerTeacher(String place) {
        Kvell_Teacher__c ana = new Kvell_Teacher__c(Center__c = places.get(place), Name = 'Ana Example', Role__c = 'Lead', Active__c = false, Email__c = 'ana@example.invalid', Employee_Number__c = '41');
        insert ana;
        return ana.Id;
    }

    private static Map<String, Object> erasing(Id teacher, String place) {
        return new Map<String, Object>{ 'erase' => teacher, 'name' => 'Ana Example', 'location' => places.get(place), 'seen' => JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '') };
    }

    // A super admin erases someone's details at a location they are let in to, and access stays as it was.
    @IsTest
    static void aSuperAdminErasesWhereTheyOpen() {
        moveOver();
        Map<String, Object> center = usual();
        ((List<Object>) center.get('letIns')).add(KvellTestAccess.letIn(places.get('Birch'), people.get('Casey').Id, KvellTestAccess.day(-1), null));
        KvellTestAccess.keep(center);
        share('Birch', 'Casey');
        Id ana = formerTeacher('Birch');
        String before = text();
        Test.startTest(); // erasing takes most of the queries one transaction may
        Map<String, Object> answer = sent('Casey', erasing(ana, 'Birch'));
        Test.stopTest();
        worked(answer);
        Assert.isTrue([SELECT Erased__c FROM Kvell_Teacher__c WHERE Id = :ana].Erased__c, 'erased');
        Assert.areEqual(before, text(), 'access is as it was');
        Assert.areEqual(0, entries().size(), 'and it was no change to it');
    }

    // Nobody else erases, today's permission or not, nor a super admin where they aren't let in, called straight too.
    @IsTest
    static void nobodyElseErases() {
        moveOver();
        Id ana = formerTeacher('Birch');
        account(new PermissionSetAssignment(AssigneeId = people.get('Blake').Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Overseer'].Id), 'insert');
        share('Birch', 'Casey');
        Test.startTest(); // its own count of queries
        refused('Only a super admin can erase a person\'s details. Nothing was erased.', sent('Dana', erasing(ana, 'Birch')), 'in charge there');
        refused('Only a super admin can erase a person\'s details. Nothing was erased.', sent('Blake', erasing(ana, 'Birch')), 'by today\'s permission');
        refused(NOT_THERE + 'Nothing was erased.', sent('Casey', erasing(ana, 'Birch')), 'a super admin not let in');
        System.runAs(people.get('Casey')) {
            try {
                KvellErase.erase(places.get('Birch'), erasing(ana, 'Birch'), Datetime.now().addMinutes(1), KvellTestAccess.ZONE);
                Assert.fail('erased without the door');
            } catch (KvellDoor.RefusalException e) {
                Assert.areEqual(NOT_THERE + 'Nothing was erased.', e.getMessage(), 'without the door');
            }
        }
        Test.stopTest();
        Assert.isFalse([SELECT Erased__c FROM Kvell_Teacher__c WHERE Id = :ana].Erased__c, 'nothing is erased');
    }

    // ---------- Kvell's email address ----------

    /** Mail to Birch's own address, which runs as Sam, who opens nothing. */
    private static void mail(String fromAddress) {
        Messaging.InboundEmail email = new Messaging.InboundEmail();
        email.fromAddress = fromAddress;
        email.subject = 'Out today';
        email.plainTextBody = 'I am sick and will be out today.';
        Messaging.InboundEnvelope envelope = new Messaging.InboundEnvelope();
        envelope.fromAddress = fromAddress;
        envelope.toAddress = BIRCH_MAIL;
        System.runAs(people.get('Sam')) {
            Messaging.InboundEmailResult result = new KvellRequestEmail().handleInboundEmail(email, envelope);
            Assert.isTrue(result.success, 'taken: ' + result.message);
        }
    }

    private static Integer requests(String source) {
        Id birch = places.get('Birch');
        return [SELECT COUNT() FROM Kvell_Request__c WHERE Center__c = :birch AND Source__c = :source];
    }

    // A request is taken from whoever opens the location, though the address runs as someone who opens nothing.
    @IsTest
    static void mailIsTakenFromWhoeverOpensTheLocation() {
        moveOver();
        share('Birch', 'Sam');
        Test.startTest(); // its own count of queries
        mail('kvell.sam@example.invalid');
        Assert.areEqual(0, requests('Email'), 'let in to none, whatever Salesforce shows');
        Id sam = people.get('Sam').Id;
        delete [SELECT Id FROM Kvell_Center__Share WHERE UserOrGroupId = :sam];
        mail('kvell.casey@example.invalid');
        Assert.areEqual(0, requests('Email'), 'a super admin who isn\'t let in');
        mail('kvell.blake@example.invalid');
        Assert.areEqual(1, requests('Email'), 'let in');
        mail('kvell.dana@example.invalid');
        Assert.areEqual(2, requests('Email'), 'in charge of what it is under');
        Id blake = people.get('Blake').Id;
        UserLogin login = [SELECT Id FROM UserLogin WHERE UserId = :blake];
        login.IsFrozen = true;
        account(login, 'update');
        mail('kvell.blake@example.invalid');
        Test.stopTest();
        Assert.areEqual(2, requests('Email'), 'let in, and frozen');
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Support_Log__c WHERE Where__c = :KvellRequestEmail.SUSPICIOUS_WHERE], 'each one not taken is flagged');
    }

    // ACCESS-67: So is a teacher's own, where the location takes them.
    @IsTest
    static void aTeachersOwnMailIsTaken() {
        moveOver();
        update new Kvell_Center__c(Id = places.get('Birch'), Teachers_Email__c = true);
        insert new Kvell_Teacher__c(Center__c = places.get('Birch'), Name = 'Ana Example', Role__c = 'Lead', Active__c = true, Email__c = 'ana@example.invalid');
        Test.startTest(); // its own count of queries
        mail('ana@example.invalid');
        mail('stranger@example.invalid');
        Test.stopTest();
        Assert.areEqual(1, requests('Teacher email'), 'hers, and nobody else\'s');
    }

    // LEAVE-82 DATA-69: someone with several jobs is one teacher: their mail is for the job at the address written to, and the day's limit is for all of them.
    @IsTest
    static void theOwnMailOfSomeoneWithSeveralJobsIsForTheJobWrittenTo() {
        moveOver();
        update new Kvell_Center__c(Id = places.get('Birch'), Teachers_Email__c = true);
        List<Kvell_Teacher__c> cards = new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = places.get('Maple'), Name = 'Ana Example', Role__c = 'Lead', Active__c = true, Email__c = 'ana@example.invalid', Employee_Number__c = '1'),
            new Kvell_Teacher__c(Center__c = places.get('Birch'), Name = 'Ana Example', Role__c = 'Lead', Active__c = true, Email__c = 'ana@example.invalid', Employee_Number__c = '2')
        };
        insert cards;
        Test.startTest(); // its own count of queries
        mail('ana@example.invalid');
        Assert.areEqual(0, requests('Teacher email'), 'two teachers with one address, joined by nobody');
        join(cards);
        mail('ana@example.invalid');
        Assert.areEqual(1, requests('Teacher email'), 'one person');
        Assert.areEqual(cards[1].Id, [SELECT Teacher__c FROM Kvell_Request__c WHERE Source__c = 'Teacher email'].Teacher__c, 'at Birch, whose address it was');
        List<Kvell_Request__c> atMaple = new List<Kvell_Request__c>();
        for (Integer i = 1; i < KvellRequestEmail.PER_TEACHER_PER_DAY; i++) {
            atMaple.add(new Kvell_Request__c(Center__c = places.get('Maple'), Teacher__c = cards[0].Id, Source__c = 'Teacher email', Status__c = 'New', Text__c = 'Out'));
        }
        insert atMaple;
        mail('ana@example.invalid');
        Assert.areEqual(1, requests('Teacher email'), 'the day\'s limit is for all their jobs');
        delete atMaple;
        insert new Kvell_Teacher__c(Center__c = places.get('Cedar'), Name = 'Bo Example', Role__c = 'Lead', Active__c = true, Email__c = 'ana@example.invalid', Employee_Number__c = '3');
        mail('ana@example.invalid');
        Test.stopTest();
        Assert.areEqual(1, requests('Teacher email'), 'someone else has the address too');
    }

    // LEAVE-82 DATA-69: the day's limit is the person's, though each of their jobs has its own address.
    @IsTest
    static void theDaysLimitCountsJobsWithTheirOwnAddresses() {
        moveOver();
        update new Kvell_Center__c(Id = places.get('Birch'), Teachers_Email__c = true);
        List<Kvell_Teacher__c> cards = new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = places.get('Maple'), Name = 'Ana Example', Role__c = 'Lead', Active__c = true, Email__c = 'ana.work@example.invalid', Employee_Number__c = '1'),
            new Kvell_Teacher__c(Center__c = places.get('Birch'), Name = 'Ana Example', Role__c = 'Lead', Active__c = true, Email__c = 'ana.home@example.invalid', Employee_Number__c = '2')
        };
        insert cards;
        join(cards);
        List<Kvell_Request__c> atMaple = new List<Kvell_Request__c>();
        for (Integer i = 0; i < KvellRequestEmail.PER_TEACHER_PER_DAY; i++) {
            atMaple.add(new Kvell_Request__c(Center__c = places.get('Maple'), Teacher__c = cards[0].Id, Source__c = 'Teacher email', Status__c = 'New', Text__c = 'Out'));
        }
        insert atMaple;
        Test.startTest(); // its own count of queries
        mail('ana.home@example.invalid');
        Assert.areEqual(0, requests('Teacher email'), 'the limit is reached at their other job');
        delete atMaple;
        mail('ana.home@example.invalid');
        Test.stopTest();
        Assert.areEqual(1, requests('Teacher email'), 'under the limit');
    }

    // ---------- one person, from joining to erasing (the step's proof) ----------

    // Salesforce gives each test its own count of queries, and the whole walk asks for more than one. So it is four links, each one
    // beginning with what the one before it leaves. The other keepers walk it in one (scripts/onePerson.test.js).

    /** Ana at Maple and at Birch, two teachers until joined. */
    private static List<Kvell_Teacher__c> anaAtBoth(Boolean isActive) {
        List<Kvell_Teacher__c> cards = new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = places.get('Maple'), Name = 'Ana Example', Role__c = 'Lead', Active__c = isActive, Employee_Number__c = '1'),
            new Kvell_Teacher__c(Center__c = places.get('Birch'), Name = 'Ana Example', Role__c = 'Lead', Active__c = isActive, Employee_Number__c = '2')
        };
        insert cards;
        return cards;
    }

    /** Mondays from one time to another, from this day on, as a screen works them out. */
    private static Map<String, Object> mondays(String firstDay, String startAt, String endAt) {
        String day = '[{"start":"' + startAt + '","end":"' + endAt + '"}]';
        return (Map<String, Object>) JSON.deserializeUntyped(
            '{"version":1,"stretches":[{"from":"' + firstDay + '","to":null,"weeks":[[' + day + ',[],[],[],[],[],[]]]}],"days":[]}'
        );
    }

    /**
     * What the first link leaves: joined, with Ana's mornings at Maple and their afternoons at Birch kept. As after a real join, both cards
     * have the ID number that stayed, Maple's, and each row keeps the number its job had.
     */
    private static void joinedWithTimes(List<Kvell_Teacher__c> cards) {
        List<Kvell_Person_Job__c> rows = new List<Kvell_Person_Job__c>();
        for (Integer i = 0; i < 2; i++) {
            String taken = JSON.serialize(mondays('2026-12-01', i == 0 ? '09:00' : '13:00', i == 0 ? '12:00' : '15:00'));
            rows.add(new Kvell_Person_Job__c(
                Person__c = 'p1', Job__c = String.valueOf(cards[i].Id), By__c = String.valueOf(people.get('Dana').Id), At__c = '2026-12-01T15:00:00.000Z', Number__c = cards[i].Employee_Number__c,
                Taken__c = taken, Length__c = taken.length(), Stretches__c = KvellTaken.read(taken).mostInALoad(), Version__c = KvellTaken.RULES_VERSION
            ));
        }
        KvellTestAccess.past('insert', rows);
        cards[1].Employee_Number__c = cards[0].Employee_Number__c;
        update cards[1];
    }

    private static Map<String, Object> onePerson(String first, Map<String, Object> change) {
        change.put('seen', KvellAccessNow.written(Datetime.now().addMinutes(1)));
        Map<String, Object> answer;
        System.runAs(people.get(first)) {
            answer = KvellOnePerson.change(change);
        }
        return answer;
    }

    // DATA-69 DATA-76: joined, then each location's screen sends when it has the person.
    @IsTest
    static void theWalkJoinedAndEachSideSendsItsTimes() {
        moveOver();
        List<Kvell_Teacher__c> cards = anaAtBoth(true);
        worked(onePerson('Dana', new Map<String, Object>{ 'do' => 'join', 'one' => cards[0].Id, 'other' => cards[1].Id, 'keep' => cards[0].Id, 'jobs' => new List<Object>{ cards[0].Id, cards[1].Id } }));
        Test.startTest(); // its own count of queries
        for (Integer i = 0; i < 2; i++) {
            Map<String, Object> taken = mondays(KvellTestAccess.day(0), i == 0 ? '09:00' : '13:00', i == 0 ? '12:00' : '15:00');
            taken.put('teacherId', String.valueOf(cards[i].Id));
            worked(sent('Dana', new Map<String, Object>{ 'taken' => new List<Object>{ taken }, 'location' => cards[i].Center__c, 'seen' => KvellAccessNow.written(Datetime.now().addMinutes(1)) }));
        }
        Test.stopTest();
        List<Kvell_Person_Job__c> rows = [SELECT Person__c, Job__c, Number__c, Taken__c, Redo__c FROM Kvell_Person_Job__c];
        Assert.areEqual(2, rows.size(), 'both jobs');
        // What the later links start from (joinedWithTimes).
        Map<String, String> had = new Map<String, String>();
        for (Kvell_Person_Job__c row : rows) had.put(row.Job__c, row.Number__c);
        Assert.areEqual(new Map<String, String>{ String.valueOf(cards[0].Id) => '1', String.valueOf(cards[1].Id) => '2' }, had, 'each row keeps the number its job had');
        for (Kvell_Teacher__c t : [SELECT Employee_Number__c FROM Kvell_Teacher__c WHERE Id IN :cards]) Assert.areEqual('1', t.Employee_Number__c, 'both cards have the one that stayed');
        Assert.areEqual(rows[0].Person__c, rows[1].Person__c, 'of one person');
        for (Kvell_Person_Job__c row : rows) Assert.isTrue(row.Taken__c != null && row.Redo__c == null, 'kept, and nothing left to work out: ' + row);
    }

    // DATA-75: each location is told when the other has them, and nothing of where.
    @IsTest
    static void theWalkEachSideIsToldNotAvailable() {
        moveOver();
        List<Kvell_Teacher__c> cards = anaAtBoth(true);
        joinedWithTimes(cards);
        Date monday = Date.today().addDays(7);
        monday = monday.addDays(7 - Math.mod(Date.newInstance(1900, 1, 1).daysBetween(monday), 7)); // January 1, 1900 was a Monday
        List<Map<String, Object>> loads = new List<Map<String, Object>>();
        Test.startTest(); // its own count of queries
        System.runAs(people.get('Dana')) {
            for (Kvell_Teacher__c card : cards) loads.add(KvellController.loadCenter(monday, monday, card.Center__c, null));
        }
        Test.stopTest();
        for (Integer i = 0; i < 2; i++) {
            List<Object> notHere = (List<Object>) JSON.deserializeUntyped(JSON.serialize(loads[i].get('notHere')));
            Assert.areEqual(1, notHere.size(), 'one time: ' + notHere);
            Map<String, Object> one = (Map<String, Object>) notHere[0];
            Assert.areEqual(new Set<String>{ 'teacherId', 'date', 'start', 'end' }, one.keySet(), 'who and when, and nothing else');
            Assert.areEqual(String.valueOf(cards[i].Id), one.get('teacherId'), 'their own teacher');
            Assert.areEqual(i == 0 ? '13:00 to 15:00' : '09:00 to 12:00', one.get('start') + ' to ' + one.get('end'), 'when the other has them');
        }
    }

    // DATA-81 DATA-71 DATA-80: a change of details reaches both; taken apart, each keeps it, one has its own number back, no times are kept
    // and neither is told of the other.
    @IsTest
    static void theWalkDetailsReachBothAndTheyAreTakenApart() {
        moveOver();
        List<Kvell_Teacher__c> cards = anaAtBoth(true);
        joinedWithTimes(cards);
        worked(card('Dana', 'Maple', cards[0].Id, new Map<String, Object>{ 'Name' => 'Zoe Quill', 'Mobile__c' => '555-555-0143', 'Employee_Number__c' => '70' }, KvellAccessNow.written(Datetime.now().addMinutes(1))));
        for (Kvell_Teacher__c t : [SELECT Name, Mobile__c, Employee_Number__c FROM Kvell_Teacher__c WHERE Id IN :cards]) {
            Assert.areEqual('Zoe Quill 555-555-0143 70', t.Name + ' ' + t.Mobile__c + ' ' + t.Employee_Number__c, 'both have it');
        }
        Test.startTest(); // its own count of queries
        worked(onePerson('Dana', new Map<String, Object>{ 'do' => 'apart', 'job' => cards[1].Id, 'jobs' => new List<Object>{ cards[0].Id, cards[1].Id } }));
        Test.stopTest();
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Person_Job__c], 'nobody is joined, and the kept times are gone with the records');
        Kvell_Teacher__c birch = [SELECT Name, Mobile__c, Employee_Number__c FROM Kvell_Teacher__c WHERE Id = :cards[1].Id];
        Assert.areEqual('Zoe Quill 555-555-0143 2', birch.Name + ' ' + birch.Mobile__c + ' ' + birch.Employee_Number__c, 'the details stay, and the old number comes back');
        Set<Id> open = new Set<Id>{ places.get('Maple'), places.get('Birch') };
        System.runAs(people.get('Dana')) {
            for (Kvell_Teacher__c t : cards) {
                KvellElsewhere.forget();
                Map<String, List<SObject>> none = new Map<String, List<SObject>>{ 'usualBlocks' => new List<Kvell_Usual_Block__c>(), 'meetings' => new List<Kvell_Meeting__c>() };
                Map<String, Object> told = KvellElsewhere.toldIn(none, t.Center__c, Date.today(), Date.today().addDays(14), null, open);
                Assert.areEqual(new Map<String, Object>(), told, 'a load adds nothing of the other');
            }
        }
    }

    // DATA-82 ACCESS-70: joined again, inactive at both, erased from one by a super admin who opens that one alone.
    @IsTest
    static void theWalkEndsWithBothErased() {
        moveOver();
        Map<String, Object> center = usual();
        ((List<Object>) center.get('letIns')).add(KvellTestAccess.letIn(places.get('Maple'), people.get('Casey').Id, KvellTestAccess.day(-1), null));
        KvellTestAccess.keep(center);
        share('Maple', 'Casey');
        List<Kvell_Teacher__c> cards = anaAtBoth(false);
        // An email and mobile on both cards, and in each history. That no name is left in all else an erasure looks through is
        // KvellEraseElsewhereTest.threeJobsFitInOneErasure.
        Map<String, Object> reached = new Map<String, Object>{ 'Email__c' => 'ana@example.invalid', 'Mobile__c' => '555-555-0142' };
        List<Kvell_Change__c> lines = new List<Kvell_Change__c>();
        for (Kvell_Teacher__c card : cards) {
            card.Email__c = (String) reached.get('Email__c');
            card.Mobile__c = (String) reached.get('Mobile__c');
            lines.add(new Kvell_Change__c(
                Center__c = card.Center__c, Label__c = 'Changed a teacher', Area__c = 'Teachers', Action__c = 'Changed',
                Records__c = JSON.serialize(new List<Object>{ new Map<String, Object>{ 'o' => 'Kvell_Teacher__c', 'id' => card.Id, 'op' => 'update', 'name' => card.Name, 'before' => reached, 'after' => reached } })
            ));
        }
        update cards;
        insert lines;
        joinedWithTimes(cards);
        Test.startTest(); // erasing takes most of the queries one transaction may
        Map<String, Object> answer = sent('Casey', erasing(cards[0].Id, 'Maple'));
        Test.stopTest();
        worked(answer);
        for (Kvell_Teacher__c t : [SELECT Name, Email__c, Mobile__c, Employee_Number__c, Erased__c FROM Kvell_Teacher__c WHERE Id IN :cards]) {
            Assert.isTrue(t.Erased__c && t.Name == KvellErase.FORMER && t.Email__c == null && t.Mobile__c == null && t.Employee_Number__c == null, 'erased at both: ' + t);
        }
        List<Kvell_Change__c> after = [SELECT Records__c FROM Kvell_Change__c WHERE Id IN :lines];
        Assert.areEqual(2, after.size(), 'each history keeps its line');
        for (Kvell_Change__c line : after) Assert.isFalse(line.Records__c.contains('ana@example.invalid') || line.Records__c.contains('555-555-0142'), line.Records__c);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Person_Job__c], 'and joined no more');
    }

    // ---------- a center not moved over ----------

    // Who opens one is still changed in Setup there, by an overseer.
    @IsTest
    static void inACenterNotMovedOverTheWordsAreTodays() {
        meet();
        Test.startTest(); // its own count of queries
        refused('Only a Kvell overseer can change who can open this location. Nothing was saved.', send('Dana', 'Oak', new Map<String, Object>{
            'op' => 'whoOpens', 'o' => 'Kvell_Center__c', 'id' => places.get('Oak'), 'name' => 'Oak Example', 'everyone' => false
        }), 'no overseer');
        refused('Who can open this location is changed in Setup. Nothing was saved.', send('Dana', 'Oak', changing('Oak', new Map<String, Object>{ 'OwnerId' => (String) people.get('Sam').Id })), 'a plain field');
        refused('Only a Kvell overseer can erase a person\'s details. Nothing was erased.', sent('Dana', erasing(places.get('Oak'), 'Oak')), 'erasing');
        Test.stopTest();
    }
}
