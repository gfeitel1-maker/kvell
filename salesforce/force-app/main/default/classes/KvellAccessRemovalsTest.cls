/**
 * Locations really deleted, in a center moved over to People and access and in one that isn't, and a delete Salesforce refuses.
 * They are apart from KvellAccessSavesTest, whose locations these are made like, for one reason: Salesforce puts everything back
 * after each test, and it refuses any later save of a location deleted and put back by someone who reaches it by a share, in the
 * next tests of the class too (docs/engineering/access-salesforce.md, "A location deleted and put back"). So no test here saves
 * a location's settings, and no test there deletes one. Every name is invented.
 */
@IsTest
private class KvellAccessRemovalsTest {
    private static final String DIVISION = 'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1';
    private static final String FILE = 'file:made-up';
    private static final String NO_ACCESS = 'You don\'t have access to Kvell. Please ask whoever manages it at your center. Nothing was saved.';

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

    // ---------- the first location, with none left ----------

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

    // ---------- a delete Salesforce refuses ----------

    // Access is saved before the location is deleted, so when the delete fails, access and its record go back to what they were.
    @IsTest
    static void aDeleteThatFailsPutsAccessBackToo() {
        moveOver();
        Kvell_Age_Group__c toddlers = new Kvell_Age_Group__c(Center__c = places.get('Birch'), Name = 'Toddlers', Children_Per_Teacher__c = 4);
        insert toddlers;
        // Another location's program names it, which Kvell never lets happen: Salesforce won't delete the age group, nor so its location.
        insert new Kvell_Program__c(Center__c = places.get('Cedar'), Name = 'Gym', Active__c = true, Place__c = 'Gym', Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0), Age_Group__c = toddlers.Id, Child_Count__c = 8);
        String before = everything();
        Test.startTest(); // its own count of queries
        Map<String, Object> answer = send('Dana', 'Birch', removing('Birch'));
        Test.stopTest();
        Assert.areEqual('refused', answer.get('kind'), String.valueOf(answer));
        Assert.isFalse(KvellDoor.isRemoving(places.get('Birch')), 'the door no longer says it is removing it');
        Assert.areEqual(before, everything(), 'its part, what was given there, the access record and the location are as they were');
        // What refused it was the delete itself, past every check: deleted without the door, Salesforce says the very same.
        String said;
        KvellDoor.removing = places.get('Birch');
        try {
            KvellLocations.remove(places.get('Birch'));
        } catch (DmlException e) {
            said = KvellAnswers.refusedSave(e);
        }
        KvellDoor.removing = null;
        Assert.isNotNull(said, 'the delete is refused without the door too');
        Assert.isFalse(said.contains('cross-reference'), said);
        Assert.areEqual(said, answer.get('message'), 'the delete\'s own words');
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
        KvellAccessParts.hold('Nothing was saved.');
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
}
