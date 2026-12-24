/**
 * What saves in a center moved over to People and access (docs/engineering/access-salesforce.md, "What must ask, once moved
 * over"): Kvell's door, erasing a person's details, and Kvell's email address. Maple and Birch are under one division, Cedar on
 * its own. Dana is in charge of the division, Blake is let in to Birch, Sam to nothing, and Casey is a super admin, which opens
 * nothing. Oak, the first location there was, came from a file of Dana's, and has a part only where a test gives it one.
 * Every name is invented.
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

    // It is the queue's, a part with nothing above it, open from today to whoever added it and to nobody else.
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

    // With no location at all, a user adds the first, and access gains the lists it lacked; nobody else does.
    @IsTest
    static void aUserAddsTheFirstLocation() {
        meet();
        List<Kvell_Center__c> all = [SELECT Id FROM Kvell_Center__c];
        delete all;
        KvellTestAccess.moveOver(new Map<String, Object>{ 'zone' => KvellTestAccess.ZONE, 'users' => new List<Object>{ KvellTestAccess.user(people.get('Sam').Id, false) } });
        Test.startTest(); // its own count of queries
        refused(NO_ACCESS, send('Dana', null, adding('Elm Example')), 'no user there');
        Id elm = made(send('Sam', null, adding('Elm Example')));
        Test.stopTest();
        Assert.areEqual(said(new List<Object>{ KvellTestAccess.part(elm, null) }), said(kept('parts')), 'its part is the only one');
        Assert.areEqual(1, kept('letIns').size(), 'as is its let-in');
        Assert.isFalse(kept().containsKey('positions'), 'a list with nothing to add isn\'t made');
        Assert.areEqual(new Set<String>{ 'Elm' }, KvellTestAccess.seen(people.get('Sam')), 'Salesforce shows it to him');
        Assert.isTrue(KvellTestAccess.seen(people.get('Dana')).isEmpty(), 'the first is every admin\'s no longer');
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

    // Any other save doesn't wait for them. It is the test's first call, as every call from a screen is its transaction's: after
    // one refused in the same transaction, Salesforce refused this save by the share the test had only just made.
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

    // Its part goes, and everything given or asked for there; the entry says what, and nothing of any other department goes.
    @IsTest
    static void aLocationRemovedTakesItsPartAndWhatWasThere() {
        moveOver();
        String birch = places.get('Birch');
        String maple = places.get('Maple');
        String sam = people.get('Sam').Id;
        String blake = people.get('Blake').Id;
        Map<String, Object> center = usual();
        String otherParts = said(new List<Object>{ KvellTestAccess.part(DIVISION, null), KvellTestAccess.part(maple, DIVISION), KvellTestAccess.part(places.get('Cedar'), null) });
        String otherPositions = said(center.get('positions'));
        Map<String, Object> lead = KvellTestAccess.position(birch, (Id) sam, '2026-01-01', '2026-02-01');
        ((List<Object>) center.get('positions')).add(lead);
        ((List<Object>) center.get('positions')).add(new Map<String, Object>{ 'Id' => 'helper', 'Part' => birch });
        Map<String, Object> stays = new Map<String, Object>{ 'Id' => 'q2', 'Want' => 'letIn', 'Part' => maple, 'User' => sam };
        center.put('requests', new List<Object>{
            new Map<String, Object>{ 'Id' => 'q1', 'Want' => 'hold', 'Position' => 'helper', 'User' => sam, 'From' => '2026-12-01', 'To' => null, 'AskedBy' => blake },
            stays,
            new Map<String, Object>{ 'Id' => 'q3', 'Want' => 'letIn', 'Part' => birch, 'User' => sam },
            new Map<String, Object>{ 'Id' => 'q4', 'Want' => 'place', 'Part' => maple, 'Under' => birch },
            'no record'
        });
        KvellTestAccess.keep(center);
        Test.startTest(); // its own count of queries
        Map<String, Object> answer = send('Dana', 'Birch', removing('Birch'));
        Test.stopTest();
        worked(answer);
        Assert.areEqual(false, answer.get('more'), 'gone at once');

        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Center__c WHERE Id = :birch], 'the location is gone');
        Assert.isFalse(KvellDoor.isRemoving(places.get('Birch')), 'and the door no longer says it is removing it');
        Assert.areEqual(otherParts, said(kept('parts')), 'its part alone');
        Assert.areEqual(otherPositions, said(kept('positions')), 'its positions alone');
        Assert.areEqual('[]', said(kept('letIns')), 'its let-in');
        Assert.areEqual(said(new List<Object>{ stays, 'no record' }), said(kept('requests')), 'the requests about it, what is no record left as it was');

        List<Map<String, Object>> entries = entries();
        Assert.areEqual(1, entries.size(), 'one entry');
        Assert.isNotNull(entries[0].remove('At'), 'when');
        Assert.areEqual(said(new Map<String, Object>{
            'By' => (String) people.get('Dana').Id, 'What' => 'removedPart', 'Part' => birch, 'Name' => 'Birch Example',
            'Positions' => new List<Object>{ new Map<String, Object>{ 'Position' => lead.get('Id'), 'Title' => 'Director' }, new Map<String, Object>{ 'Position' => 'helper' } },
            'Holders' => new List<Object>{ new Map<String, Object>{ 'Position' => lead.get('Id'), 'User' => sam, 'From' => '2026-01-01', 'To' => '2026-02-01' } },
            'LetIns' => new List<Object>{ new Map<String, Object>{ 'LetIn' => 'let-in ' + birch + ' ' + blake, 'User' => blake, 'Part' => birch, 'From' => KvellTestAccess.day(-30), 'To' => KvellTestAccess.day(30) } },
            'Requests' => new List<Object>{
                new Map<String, Object>{ 'Want' => 'hold', 'Position' => 'helper', 'User' => sam, 'From' => '2026-12-01', 'AskedBy' => blake },
                new Map<String, Object>{ 'Want' => 'letIn', 'Part' => birch, 'User' => sam },
                new Map<String, Object>{ 'Want' => 'place', 'Part' => maple, 'Under' => birch }
            }
        }), said(entries[0]), 'what it says');
    }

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

    // A big one goes over several calls: its part stays until the call that deletes it.
    @IsTest
    static void aLocationRemovedOverSeveralCallsKeepsItsPartUntilItIsGone() {
        meet();
        Map<String, Object> center = usual();
        ((List<Object>) center.get('parts')).add(KvellTestAccess.part(places.get('Oak'), DIVISION));
        KvellTestAccess.moveOver(center); // Oak is as its file left it, and shared with every admin still
        share('Maple', 'Dana');
        String before = text();
        KvellLocations.MOST_AT_ONCE = 1;
        Map<String, Object> first = send('Dana', 'Oak', removing('Oak'));
        worked(first);
        Assert.areEqual(true, first.get('more'), 'there is more to remove');
        Assert.areEqual(before, text(), 'its part is there still');
        Assert.areEqual(0, entries().size(), 'and nothing is said of it yet');
        Test.startTest(); // its own count of queries
        Map<String, Object> last = send('Dana', 'Oak', removing('Oak'));
        Test.stopTest();
        worked(last);
        Assert.areEqual(false, last.get('more'), 'gone');
        Assert.areEqual(said(usual().get('parts')), said(kept('parts')), 'and its part with it');
        Assert.areEqual(1, entries().size(), 'one entry for it all');
        Assert.areEqual('Oak Example', entries()[0].get('Name'), 'what it was called');
    }

    // With a part under it, the first of those calls is refused and removes nothing.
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

    // ---------- who opens a location ----------

    // It is no longer changed on a location, by any way in, whoever asks.
    @IsTest
    static void whoOpensALocationIsChangedInPeopleAndAccess() {
        moveOver();
        String before = everything();
        Test.startTest(); // its own count of queries
        Map<String, Object> toEveryone = new Map<String, Object>{ 'op' => 'whoOpens', 'o' => 'Kvell_Center__c', 'id' => places.get('Birch'), 'name' => 'Birch Example', 'everyone' => true };
        // First, as in a call of its own: see aLocationsSettingsAreSavedWhileAccessIsChanged.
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

    // A person undoes their own change while they open its location, and not once they don't.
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

    // So is a teacher's own, where the location takes them.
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

    // ---------- a center not moved over ----------

    // A location is added and removed there as today, whoever added it owning it, with nothing kept of access and no query more.
    @IsTest
    static void inACenterNotMovedOverALocationComesAndGoesAsToday() {
        meet();
        Test.startTest(); // its own count of queries
        Id elm = made(send('Dana', 'Oak', adding('Elm Example')));
        Kvell_Center__c saved = [SELECT OwnerId, Only_People_Chosen__c FROM Kvell_Center__c WHERE Id = :elm];
        Assert.areEqual(people.get('Dana').Id, saved.OwnerId, 'hers');
        Assert.isTrue(saved.Only_People_Chosen__c, 'kept to the people chosen');
        KvellAccessStore.busyInTest = true; // nothing there takes the lock
        Integer before = Limits.getQueries();
        KvellAccessParts.hold();
        KvellAccessParts.added(elm);
        KvellAccessParts.removed(elm, 'Elm Example', true);
        Assert.areEqual(before, Limits.getQueries(), 'it is known already that the center isn\'t moved over');
        places.put('Elm', elm);
        Map<String, Object> answer = send('Dana', 'Elm', removing('Elm'));
        Test.stopTest();
        worked(answer);
        Assert.areEqual(false, answer.get('more'), 'gone');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Center__c WHERE Id = :elm], 'and not there');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Access__c] + [SELECT COUNT() FROM Kvell_Access_Entry__c], 'nothing of access is kept');
    }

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
