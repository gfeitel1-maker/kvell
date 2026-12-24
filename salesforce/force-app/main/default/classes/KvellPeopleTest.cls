/**
 * People and access on Salesforce (KvellPeople and what it needs; docs/engineering/access-salesforce.md, "Removing someone" and
 * "The calls"), with real, separate people. Maple and Birch are under one division, Cedar on its own. Dana is in charge of the
 * division; Blake is let in to Birch, and by another sign-in, Bo, to Maple; Sam is a user who opens nothing; Casey and Robin are
 * the super admins; Jordan holds Kvell Admin and is no user yet. Every name is invented.
 */
@IsTest
private class KvellPeopleTest {
    private static final String DIVISION = 'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1';
    private static final String COPY = 'Kvell_Example_Copy';
    private static final Set<String> RIGHT = new Set<String>{ 'Maple Dana Chosen__c Edit', 'Birch Dana Chosen__c Edit', 'Birch Blake Chosen__c Edit', 'Maple Bo Chosen__c Edit' };

    private static Map<String, Id> places = new Map<String, Id>();
    private static Map<String, User> people = new Map<String, User>();

    @TestSetup
    static void threeLocationsAndSevenPeople() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            PermissionSet copied = new PermissionSet(Name = COPY, Label = 'Kvell Example Copy');
            insert copied;
            insert new ObjectPermissions(
                ParentId = copied.Id, SobjectType = 'Kvell_Center__c', PermissionsRead = true, PermissionsCreate = false, PermissionsEdit = false,
                PermissionsDelete = false, PermissionsViewAllRecords = false, PermissionsModifyAllRecords = false
            );
            for (String first : new List<String>{ 'Dana', 'Sam', 'Casey', 'Robin', 'Jordan' }) KvellTestAccess.person(first, new List<String>{ 'Kvell_Admin' }, null);
            KvellTestAccess.person('Blake', new List<String>{ 'Kvell_Admin', COPY }, null);
            KvellTestAccess.person('Bo', new List<String>{ 'Kvell_Admin', 'Kvell_Overseer' }, null);
        }
        for (String name : new List<String>{ 'Maple Example', 'Birch Example', 'Cedar Example' }) KvellTestLocations.forPeopleChosen(name, KvellTestAccess.ZONE);
    }

    private static void meet() {
        places = KvellTestAccess.locations();
        people = KvellTestAccess.people();
    }

    /** The center moved over, its access holding these records, the queue owning its departments and their shares right. */
    private static void moveOver(Map<String, Object> center) {
        KvellTestAccess.moveOver(center);
        List<Kvell_Center__c> all = [SELECT Id FROM Kvell_Center__c];
        update all; // the queue's from here on
        KvellAccessShares.match(new Set<Id>(places.values()), new Set<Id>());
    }

    private static void moveOver() {
        meet();
        moveOver(usual());
    }

    private static Id idOf(String first) {
        return people.get(first).Id;
    }

    /** Everyone's usual access; Bo's sign-in is Blake's. */
    private static Map<String, Object> usual() {
        List<Object> users = new List<Object>();
        for (String first : new List<String>{ 'Dana', 'Blake', 'Bo', 'Sam', 'Casey', 'Robin' }) users.add(KvellTestAccess.user(idOf(first), first == 'Casey' || first == 'Robin'));
        ((Map<String, Object>) users[2]).put('Person', 'person of ' + idOf('Blake'));
        Map<String, Object> center = KvellTestAccess.center(
            new List<Object>{
                KvellTestAccess.part(DIVISION, null), KvellTestAccess.part(places.get('Maple'), DIVISION), KvellTestAccess.part(places.get('Birch'), DIVISION), KvellTestAccess.part(places.get('Cedar'), null)
            },
            users,
            new List<Object>{ KvellTestAccess.position(DIVISION, idOf('Dana'), KvellTestAccess.day(-30), null) },
            new List<Object>{
                KvellTestAccess.letIn(places.get('Birch'), idOf('Blake'), KvellTestAccess.day(-30), KvellTestAccess.day(30)), KvellTestAccess.letIn(places.get('Maple'), idOf('Bo'), KvellTestAccess.day(-30), null)
            }
        );
        center.put('requests', new List<Object>());
        return center;
    }

    /** The same, with these people removed and nothing left to them in Kvell. */
    private static Map<String, Object> without(Set<String> gone) {
        Map<String, Object> center = usual();
        for (Object one : (List<Object>) center.get('users')) {
            for (String first : gone) if (((Map<String, Object>) one).get('Id') == (String) idOf(first)) ((Map<String, Object>) one).put('Removed', true);
        }
        center.put('letIns', new List<Object>());
        return center;
    }

    /** A request to let someone in to a place from today. */
    private static Map<String, Object> asking(String place, String first) {
        return new Map<String, Object>{ 'do' => 'ask', 'want' => 'letIn', 'part' => places.get(place), 'user' => idOf(first), 'from' => KvellTestAccess.day(0) };
    }

    private static Map<String, Object> removing(String first) {
        return new Map<String, Object>{ 'do' => 'remove', 'user' => idOf(first) };
    }

    // ---------- the calls, as a screen makes them ----------

    private static Map<String, Object> asReceived(Object answer) {
        return (Map<String, Object>) JSON.deserializeUntyped(JSON.serialize(answer));
    }

    private static Map<String, Object> sentText(String first, String change) {
        Object answer;
        System.runAs(people.get(first)) {
            answer = KvellPeople.change(change);
        }
        return asReceived(answer);
    }

    private static Map<String, Object> sent(String first, Map<String, Object> change) {
        return sentText(first, JSON.serialize(change));
    }

    private static Map<String, Object> page(String first) {
        Object answer;
        System.runAs(people.get(first)) {
            answer = KvellPeople.page();
        }
        return asReceived(answer);
    }

    private static Map<String, Object> older(String first, Integer before) {
        Object answer;
        System.runAs(people.get(first)) {
            answer = KvellPeople.older(before);
        }
        return asReceived(answer);
    }

    private static void finish(String first, String user) {
        System.runAs(people.get(first)) {
            Assert.areEqual(true, KvellPeople.finish(user).get('ok'), 'finish answers');
        }
    }

    /** The words page, older or finish is refused in; null when it isn't. */
    private static String refusalOf(String call, String first) {
        try {
            if (call == 'page') page(first);
            else if (call == 'older') older(first, 1);
            else finish(first, null);
            return null;
        } catch (AuraHandledException e) {
            return e.getMessage();
        }
    }

    private static void refused(String kind, String why, Map<String, Object> answer, String said) {
        Assert.areEqual(false, answer.get('ok'), said + ': ' + answer);
        Assert.areEqual(kind, answer.get('kind'), said + ': ' + answer);
        Assert.areEqual(why, answer.get('why'), said + ': ' + answer);
        Assert.areEqual(KvellPeople.WHY.get(why) + ' Nothing was saved.', answer.get('message'), said);
    }

    // ---------- what is there ----------

    /** Everything a change to access could change, as text. */
    private static String everything() {
        return JSON.serialize(new List<Object>{
            [SELECT Body_1__c, Shares_At__c FROM Kvell_Access__c], [SELECT Seq__c, Body__c FROM Kvell_Access_Entry__c ORDER BY Seq__c],
            [SELECT Id, OwnerId, Only_People_Chosen__c FROM Kvell_Center__c ORDER BY Id], [SELECT Id, UserOrGroupId, RowCause FROM Kvell_Center__Share ORDER BY Id]
        });
    }

    private static Integer jobs() {
        return [SELECT COUNT() FROM AsyncApexJob WHERE ApexClass.Name IN ('KvellAccessSets', 'KvellAccessJob')];
    }

    /** The permission sets someone holds by themselves, by name. */
    private static Set<String> sets(String first) {
        Set<String> found = new Set<String>();
        for (PermissionSetAssignment a : [
            SELECT PermissionSet.Name FROM PermissionSetAssignment WHERE AssigneeId = :idOf(first) AND PermissionSet.IsOwnedByProfile = false AND PermissionSetGroupId = null
        ]) found.add(a.PermissionSet.Name);
        return found;
    }

    private static List<Object> entries() {
        List<Object> found = new List<Object>();
        for (Kvell_Access_Entry__c e : [SELECT Body__c FROM Kvell_Access_Entry__c ORDER BY Seq__c]) found.add(JSON.deserializeUntyped(e.Body__c));
        return found;
    }

    /** One of a list's records, by a field. */
    private static Map<String, Object> byField(Object records, String field, String value) {
        for (Object one : (List<Object>) records) if (((Map<String, Object>) one).get(field) == value) return (Map<String, Object>) one;
        return null;
    }

    private static Map<String, Object> salesforceOf(Map<String, Object> page) {
        return (Map<String, Object>) page.get('salesforce');
    }

    /**
     * What the page says is left in Salesforce of each person removed, by first name; someone with nothing left isn't there. The profile
     * every person here has is left out of `reads`: whether it reads a location is each org's own.
     */
    private static Map<String, Map<String, Object>> left() {
        Map<String, Object> said = (Map<String, Object>) salesforceOf(page('Casey')).get('left');
        Map<String, Map<String, Object>> found = new Map<String, Map<String, Object>>();
        for (String first : people.keySet()) {
            Map<String, Object> theirs = (Map<String, Object>) said.get((String) idOf(first));
            if (theirs == null) continue;
            List<Object> reads = new List<Object>();
            for (Object name : (List<Object>) theirs.get('reads')) if (name != 'Standard User') reads.add(name);
            theirs.put('reads', reads);
            found.put(first, theirs);
        }
        return found;
    }

    /** Something done to Salesforce's own records, apart from those a test has saved, as Salesforce asks. */
    private static void account(SObject row, String operation) {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            KvellTestAccess.plainly(operation, row);
        }
    }

    private static void freeze(String first) {
        UserLogin login = [SELECT Id FROM UserLogin WHERE UserId = :idOf(first)];
        login.IsFrozen = true;
        account(login, 'update');
    }

    /** The second save of a removal, here and now. */
    private static void takeSets(Set<Id> signIns) {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            new KvellAccessSets(signIns).execute(null);
        }
    }

    // ---------- a center not moved over ----------

    // Every call is refused and does nothing, whoever asks.
    @IsTest
    static void aCenterNotMovedOverIsToldSo() {
        meet();
        String before = everything();
        Integer jobs = jobs();
        for (String first : new List<String>{ 'Casey', 'Bo' }) {
            for (String call : new List<String>{ 'page', 'older', 'finish' }) Assert.areEqual(KvellPeople.NOT_SET_UP, refusalOf(call, first), call + ', ' + first);
            Assert.areEqual(new Map<String, Object>{ 'ok' => false, 'kind' => 'refused', 'message' => KvellPeople.NOT_SET_UP }, sent(first, removing('Blake')), 'a change, ' + first);
        }
        KvellAccessSets.take(new Set<Id>{ idOf('Blake') });
        takeSets(new Set<Id>{ idOf('Blake') });
        KvellAccessDepartments.takeFrom(new Set<Id>{ UserInfo.getUserId() });
        Assert.areEqual(before, everything(), 'nothing has changed');
        Assert.areEqual(jobs, jobs(), 'no job');
        Assert.isTrue(sets('Blake').contains('Kvell_Admin'), 'no permission set taken');
    }

    // ---------- the page ----------

    // Two people of one name are told apart by their emails, or by their usernames where they share the email too, and nobody else's is given.
    @IsTest
    static void twoPeopleOfOneNameAreToldApart() {
        // Two Alexes with an email each, and two Quinns who share one.
        List<User> made = new List<User>();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (List<String> one : new List<List<String>>{
                new List<String>{ 'Alex', 'alex.one' }, new List<String>{ 'Alex', 'alex.two' }, new List<String>{ 'Quinn', 'quinn' }, new List<String>{ 'Quinn', 'quinn' }
            }) {
                User person = KvellTestAccess.person(one[0], new List<String>{ 'Kvell_Admin' }, null, 'kvell.' + one[1] + '@example.invalid');
                made.add([SELECT Id, Email, Username FROM User WHERE Id = :person.Id]);
            }
        }
        moveOver();

        Object given = page('Casey').get('people');
        for (User person : made) {
            String expected = person.Email.startsWith('kvell.alex') ? person.Email : person.Username;
            Assert.areEqual(expected, byField(given, 'id', person.Id).get('email'), 'what tells them apart');
        }
        for (String first : new List<String>{ 'Casey', 'Dana', 'Sam' }) Assert.isFalse(byField(given, 'id', idOf(first)).containsKey('email'), first + ' is the only one of that name');
    }

    // A super admin sees all of it: names, how each person stands, what a yes to each request would be and show, and what Salesforce shows past Kvell.
    @IsTest
    static void aSuperAdminSeesEverything() {
        meet();
        Map<String, Object> center = usual();
        ((List<Object>) center.get('positions')).add(KvellTestAccess.position(places.get('Cedar'), idOf('Dana'), KvellTestAccess.day(-30), null)); // so she may ask for it to move
        ((List<Object>) center.get('users')).add(new Map<String, Object>{ 'Id' => 'nobody-1', 'Person' => 'someone gone', 'Removed' => true });
        ((List<Object>) center.get('users')).add(new Map<String, Object>{ 'Id' => 'nobody-2' });
        center.put('requests', new List<Object>{
            new Map<String, Object>{ 'Id' => 'q1', 'Want' => 'letIn', 'Part' => places.get('Maple'), 'User' => idOf('Sam'), 'From' => KvellTestAccess.day(0), 'AskedBy' => idOf('Dana') },
            new Map<String, Object>{ 'Id' => 'q2', 'Want' => 'super', 'User' => idOf('Casey'), 'AskedBy' => idOf('Dana') },
            new Map<String, Object>{ 'Id' => 'q3', 'Want' => 'place', 'Part' => places.get('Cedar'), 'Under' => DIVISION, 'AskedBy' => idOf('Dana') },
            new Map<String, Object>{ 'Id' => 'q4', 'Want' => 'letIn', 'Part' => DIVISION, 'User' => idOf('Jordan'), 'SameAs' => null, 'From' => KvellTestAccess.day(0), 'AskedBy' => idOf('Dana') }
        });
        moveOver(center);
        freeze('Sam');
        KvellTestAccess.past('update', new Kvell_Access__c(Id = [SELECT Id FROM Kvell_Access__c].Id, Seen_Past__c = JSON.serialize(new Map<String, Object>{
            'At' => Datetime.newInstanceGmt(2026, 12, 23, 6, 0, 0), 'Day' => '2026-12-23', 'People' => 1,
            'Most' => new List<Object>{ new Map<String, Object>{ 'User' => idOf('Sam'), 'Count' => 2, 'First' => new List<Id>{ places.get('Birch'), places.get('Cedar') } } }
        })));

        Test.startTest(); // its own count of queries
        Map<String, Object> page = page('Casey');
        Integer queries = Limits.getQueries();
        Test.stopTest();
        Assert.areEqual(
            new Set<String>{ 'ok', 'me', 'day', 'zone', 'parts', 'users', 'positions', 'letIns', 'requests', 'record', 'people', 'pointOut', 'salesforce' }, page.keySet(), 'its fields'
        );
        Assert.areEqual((String) idOf('Casey'), page.get('me'), 'who asks');
        Assert.areEqual(KvellTestAccess.day(0), page.get('day'), 'the center\'s day');
        Assert.areEqual('Maple Example', byField(page.get('parts'), 'Id', places.get('Maple')).get('Name'), 'a department\'s name is its location\'s');
        Assert.isTrue(byField(page.get('parts'), 'Id', DIVISION).containsKey('Name') && byField(page.get('parts'), 'Id', DIVISION).get('Name') == null, 'a part with none says so');
        Assert.areEqual(8, ((List<Object>) page.get('users')).size(), 'every user, as stored');
        Assert.areEqual(false, byField(page.get('users'), 'Id', idOf('Sam')).get('Removed'), 'someone turned off isn\'t shown as removed');
        Map<String, String> standing = new Map<String, String>{
            idOf('Casey') => 'user', idOf('Jordan') => 'new', idOf('Sam') => 'off', 'nobody-1' => 'removed', 'nobody-2' => 'unclear'
        };
        for (String id : standing.keySet()) Assert.areEqual(standing.get(id), byField(page.get('people'), 'id', id).get('standing'), id + ' stands');
        Assert.areEqual('Jordan Example', byField(page.get('people'), 'id', idOf('Jordan')).get('name'), 'by name');
        Assert.isNull(byField(page.get('people'), 'id', 'nobody-1').get('name'), 'someone with no account has no name');

        Map<String, String> may = new Map<String, String>{ 'q1' => 'no', 'q2' => 'no', 'q3' => 'yes', 'q4' => 'yes' }; // Sam is turned off; Casey is one already
        for (String id : may.keySet()) Assert.areEqual(may.get(id), byField(page.get('requests'), 'Id', id).get('may'), 'a yes to ' + id);
        Map<String, Object> shows = (Map<String, Object>) byField(page.get('requests'), 'Id', 'q4').get('shows');
        Assert.areEqual(new List<Object>{ DIVISION, (String) places.get('Maple'), (String) places.get('Birch') }, shows.get('opens'), 'what it would open');
        Assert.areEqual('new', shows.get('who'), 'to someone new');
        Assert.areEqual(8, shows.get('users'), 'of how many');
        shows = (Map<String, Object>) byField(page.get('requests'), 'Id', 'q3').get('shows');
        Assert.areEqual(new List<Object>{ (String) idOf('Dana') }, shows.get('to'), 'whom a move opens it to');

        Map<String, Object> salesforce = salesforceOf(page);
        Assert.areEqual(new Set<String>{ 'entries', 'from', 'seesAll', 'seenPast', 'left', 'sharesAt' }, salesforce.keySet(), 'what only Salesforce says');
        Assert.areEqual(0, salesforce.get('entries'), 'no entry yet');
        Assert.isNull(salesforce.get('from'), 'so nowhere they start');
        Map<String, Object> seesAll = (Map<String, Object>) salesforce.get('seesAll');
        Assert.isNotNull(byField(seesAll.get('people'), 'id', idOf('Bo')), 'today\'s all-locations permission sees every one');
        Assert.isNull(byField(seesAll.get('people'), 'id', idOf('Dana')), 'someone in charge doesn\'t');
        Assert.isTrue((Integer) seesAll.get('count') >= 1, 'how many');
        Map<String, Object> seenPast = (Map<String, Object>) salesforce.get('seenPast');
        Assert.areEqual('2026-12-23', seenPast.get('day'), 'when it was looked for');
        Map<String, Object> most = (Map<String, Object>) ((List<Object>) seenPast.get('most'))[0];
        Assert.areEqual('Sam Example', most.get('name'), 'who sees too much');
        Assert.areEqual(new List<Object>{ 'Birch Example', 'Cedar Example' }, most.get('first'), 'and what');
        Assert.areEqual(new Map<String, Object>(), salesforce.get('left'), 'nobody with an account is removed');
        Assert.isTrue(queries <= 60, queries + ' queries');
        System.debug(LoggingLevel.INFO, 'The page: ' + queries + ' queries');
    }

    // Someone in charge is given only the parts they may ask for, and nothing that says more; everyone else is refused, each in their words.
    @IsTest
    static void othersSeeOnlyWhatTheyMayAskFor() {
        meet();
        Map<String, Object> center = usual();
        ((List<Object>) center.get('parts')).add(KvellTestAccess.part('top', null));
        ((Map<String, Object>) ((List<Object>) center.get('parts'))[0]).put('Under', 'top');
        ((List<Object>) center.get('positions')).add(KvellTestAccess.position('top', idOf('Robin'), KvellTestAccess.day(-30), null));
        center.put('requests', new List<Object>{
            new Map<String, Object>{ 'Id' => 'q1', 'Want' => 'letIn', 'Part' => places.get('Maple'), 'User' => idOf('Sam'), 'From' => KvellTestAccess.day(0), 'AskedBy' => idOf('Dana') },
            new Map<String, Object>{ 'Id' => 'q2', 'Want' => 'letIn', 'Part' => places.get('Birch'), 'User' => idOf('Sam'), 'From' => KvellTestAccess.day(0), 'AskedBy' => idOf('Robin') },
            new Map<String, Object>{ 'Id' => 'q3', 'Want' => 'letIn', 'Part' => places.get('Cedar'), 'User' => idOf('Sam'), 'From' => KvellTestAccess.day(0), 'AskedBy' => idOf('Dana') }
        });
        moveOver(center);
        Test.startTest(); // its own count of queries
        Map<String, Object> page = page('Dana');
        Assert.areEqual(new Set<String>{ 'ok', 'me', 'day', 'zone', 'parts', 'positions', 'requests', 'openers', 'people' }, page.keySet(), 'its fields');
        Assert.areEqual(3, ((List<Object>) page.get('parts')).size(), 'the division and the two under it');
        Assert.isFalse(byField(page.get('parts'), 'Id', DIVISION).containsKey('Under'), 'nobody says there is something above');
        Assert.areEqual(DIVISION, byField(page.get('parts'), 'Id', places.get('Maple')).get('Under'), 'what is theirs is said');
        Assert.areEqual(1, ((List<Object>) page.get('positions')).size(), 'the positions there');
        Assert.areEqual(1, ((List<Object>) page.get('requests')).size(), 'what she asked for, where she still may');
        Assert.areEqual(new Set<String>{ 'Id', 'Want', 'Part', 'User', 'From', 'AskedBy' }, byField(page.get('requests'), 'Id', 'q1').keySet(), 'as it is stored');

        Map<String, Object> birch = byField(page.get('openers'), 'part', places.get('Birch'));
        Assert.areEqual(
            new List<Object>{
                new Map<String, Object>{ 'id' => (String) idOf('Dana'), 'how' => 'above' }, new Map<String, Object>{ 'id' => (String) idOf('Robin'), 'how' => 'above' },
                new Map<String, Object>{ 'id' => (String) idOf('Blake'), 'how' => 'letIn' }
            }, birch.get('people'), 'who opens Birch, and only by which way'
        );
        Assert.isFalse(JSON.serialize(page).contains('"top"'), 'what is above is never named');

        Assert.areEqual(KvellPeople.NOT_IN_CHARGE, refusalOf('page', 'Blake'), 'someone let in');
        Assert.areEqual(KvellPeople.NOT_IN_CHARGE, refusalOf('older', 'Dana'), 'the record is a super admin\'s');
        Assert.areEqual(KvellPeople.NOT_IN_CHARGE, refusalOf('finish', 'Dana'), 'and so is this');
        Assert.areEqual(KvellLocations.NONE_TO_OPEN, refusalOf('page', 'Jordan'), 'someone who is no user');
        Test.stopTest();
    }

    // With no day nobody is in charge of anything; with no records, or turned off, nobody is anyone.
    @IsTest
    static void nobodyIsAnsweredFromRecordsThatCanNotBeRead() {
        moveOver();
        freeze('Robin');
        Test.startTest(); // its own count of queries
        Assert.areEqual(KvellLocations.NONE_TO_OPEN, refusalOf('page', 'Robin'), 'a super admin who is frozen');
        Map<String, Object> center = usual();
        center.put('zone', 'America/Nowhere');
        KvellTestAccess.keep(center);
        Assert.areEqual(KvellPeople.NOT_IN_CHARGE, refusalOf('page', 'Casey'), 'no day');
        refused('refused', 'unreadable', sent('Casey', removing('Sam')), 'no day');
        KvellTestAccess.keepText('Maple');
        Assert.areEqual(KvellLocations.NONE_TO_OPEN, refusalOf('page', 'Casey'), 'nothing can be read');
        // Someone turned off is told so before the records are said to be unreadable; anyone else isn't.
        refused('refused', 'notAUser', sent('Robin', removing('Sam')), 'turned off');
        refused('refused', 'unreadable', sent('Casey', removing('Sam')), 'nothing can be read');
        refused('refused', 'unreadable', sent('Jordan', removing('Sam')), 'nor said of someone who is no user');
        Test.stopTest();
    }

    // The newest entries with how many there are, those before them as they are asked for, and every super admin made by one alone, however old.
    @IsTest
    static void olderEntriesAreAskedFor() {
        moveOver();
        for (Integer i = 0; i < 7; i++) {
            KvellTestAccess.past('insert', new Kvell_Access_Entry__c(Seq__c = i, Alone__c = i == 1, Body__c = i == 2 ? 'Maple' : JSON.serialize(new Map<String, Object>{ 'What' => 'entry ' + i })));
        }
        KvellAccessStore.mostEntries = 3;
        Test.startTest(); // its own count of queries
        Map<String, Object> page = page('Casey');
        Assert.areEqual('["entry 4","entry 5","entry 6"]', whats(page.get('record')), 'the newest, in the order they were made');
        Assert.areEqual(7, salesforceOf(page).get('entries'), 'of how many');
        Assert.areEqual(4, salesforceOf(page).get('from'), 'from which place');
        Assert.areEqual(new List<Object>{ 1 }, page.get('pointOut'), 'by its place in all of them');
        Map<String, Object> before = older('Casey', 4);
        Assert.areEqual('["entry 1",null,"entry 3"]', whats(before.get('record')), 'those before, one that can\'t be read in its place');
        Assert.areEqual(1, before.get('from'), 'from which');
        before = older('Casey', 1);
        Assert.areEqual('["entry 0"]', whats(before.get('record')), 'the first');
        before = older('Casey', 0);
        Assert.isTrue(((List<Object>) before.get('record')).isEmpty() && before.get('from') == null, 'and none before it');
        KvellAccessStore.mostText = 1;
        Assert.areEqual('["entry 6"]', whats(older('Casey', 7).get('record')), 'long ones are fewer, and always one');
        Test.stopTest();
    }

    private static String whats(Object record) {
        List<Object> found = new List<Object>();
        for (Object one : (List<Object>) record) found.add(one == null ? null : ((Map<String, Object>) one).get('What'));
        return JSON.serialize(found);
    }

    // ---------- a change ----------

    // Asked for by whoever is in charge, shown to a super admin, and given: the record says both, and Salesforce shows them the department at once.
    @IsTest
    static void whatIsAskedForIsGivenOnceItIsSeen() {
        moveOver();
        Test.startTest(); // its own count of queries
        Map<String, Object> asked = sent('Dana', asking('Maple', 'Sam'));
        Assert.areEqual(true, asked.get('ok'), String.valueOf(asked));
        String request = (String) asked.get('id');
        Assert.isTrue(Pattern.matches('[0-9a-f]{32}', request), 'the request\'s id: ' + request);
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), 'asking opens nothing');

        Map<String, Object> yes = new Map<String, Object>{ 'do' => 'decide', 'request' => request, 'yes' => true };
        String before = everything();
        refused('changed', 'shown', sent('Casey', yes), 'a yes to what wasn\'t shown');
        yes.put('shows', new Map<String, Object>{ 'opens' => new List<Object>{ places.get('Maple') }, 'to' => new List<Object>{ idOf('Sam') }, 'who' => 'user', 'person' => null, 'removedAt' => null });
        refused('changed', 'shown', sent('Casey', yes), 'nor with a field left out');
        Assert.areEqual(before, everything(), 'nothing is saved');
        ((Map<String, Object>) yes.get('shows')).put('users', null);
        Map<String, Object> given = sent('Casey', yes);
        Assert.areEqual(true, given.get('ok'), String.valueOf(given));
        Assert.areEqual(false, given.get('alone'), 'there are two super admins');
        Test.stopTest();

        List<Object> entries = entries();
        Assert.areEqual('["asked","approved"]', whats(entries), 'both are in the record');
        Assert.areEqual((String) idOf('Casey'), ((Map<String, Object>) entries[1]).get('By'), 'by whom');
        Map<String, Object> letIn = byField(KvellAccessStore.read().get('letIns'), 'Id', (String) given.get('id'));
        Assert.areEqual((String) idOf('Sam'), letIn.get('User'), 'the let-in\'s id is answered');
        Set<String> rows = RIGHT.clone();
        rows.add('Maple Sam Chosen__c Edit');
        Assert.areEqual(rows, KvellTestAccess.shares(), 'and its share is written in the same save');
    }

    // Everything that refuses a change leaves all of it as it was, and asks for no job.
    @IsTest
    static void aRefusedChangeSavesNothing() {
        moveOver();
        String before = everything();
        Integer jobs = jobs();
        Test.startTest(); // its own count of queries
        refused('refused', 'notAUser', sent('Jordan', asking('Maple', 'Sam')), 'someone who is no user');
        refused('refused', 'notAllowed', sent('Blake', asking('Maple', 'Sam')), 'someone let in');
        refused('refused', 'notAllowed', sent('Dana', removing('Sam')), 'someone in charge');
        refused('refused', 'gone', sent('Casey', new Map<String, Object>{ 'do' => 'decide', 'request' => 'nothing', 'yes' => true }), 'a request that isn\'t there');
        for (String text : new List<String>{ null, '', 'Maple', '"stepDown"', '[]', '{ "do": "dance" }', '{ "do": "stepDown", "note": ["\uFFFD"] }', JSON.serialize(new Map<String, Object>{ 'do' => 'stepDown', 'note' => 'x'.repeat(KvellPeople.LONGEST_CHANGE) }) }) {
            refused('refused', 'unreadable', sentText('Casey', text), 'sent ' + (text == null ? null : text.left(80)));
        }
        // Salesforce's own words: a person needs Kvell Admin first.
        Map<String, Object> unknown = asking('Maple', 'Sam');
        unknown.put('user', UserInfo.getOrganizationId());
        refused('refused', 'unknownPerson', sent('Dana', unknown), 'nobody Kvell knows');
        refused('warn', 'oneSuperAdmin', sent('Casey', removing('Robin')), 'a removal that leaves one super admin');
        Map<String, Object> unsure = removing('Robin');
        unsure.put('sure', 'true');
        refused('warn', 'oneSuperAdmin', sent('Casey', unsure), 'sure that isn\'t exactly true');
        Assert.areEqual(before, everything(), 'nothing has changed');
        Assert.areEqual(jobs, jobs(), 'no job was asked for');
        Test.stopTest();
        Assert.isTrue(sets('Robin').contains('Kvell_Admin'), 'no permission set taken');
    }

    // Half a character is refused wherever it is, a whole emoji isn't, and nor is anything else that isn't plain letters.
    @IsTest
    static void halfACharacterIsRefused() {
        moveOver();
        Test.startTest(); // its own count of queries
        Map<String, Object> adding = new Map<String, Object>{ 'do' => 'addPosition', 'part' => DIVISION, 'title' => '' };
        String text = JSON.serialize(adding).replace('"title":""', '"title":"Lead X"');
        Assert.isTrue(text.contains('Lead X'), text);
        for (String half : new List<String>{ '\\ud83d', '\\ude00', '\\ude00\\ud83d', '\\ufffd' }) refused('refused', 'unreadable', sentText('Casey', text.replace('X', half)), half);
        for (String whole : new List<String>{ '\\ud83d\\ude00', '\\u00e9' }) Assert.areEqual(true, sentText('Casey', text.replace('X', whole)).get('ok'), whole);
        Test.stopTest();
    }

    // An id of 15 characters, as some of Salesforce's own pages give it, is the same person and the same location.
    @IsTest
    static void aShortIdIsTheSamePerson() {
        moveOver();
        Map<String, Object> asked = asking('Maple', 'Sam');
        asked.put('user', ((String) idOf('Sam')).left(15));
        asked.put('part', ((String) places.get('Maple')).left(15));
        Assert.areEqual(true, sent('Dana', asked).get('ok'), 'asked for');
        Map<String, Object> request = (Map<String, Object>) ((List<Object>) KvellAccessStore.read().get('requests'))[0];
        Assert.areEqual((String) idOf('Sam'), request.get('User'), 'kept as 18');
        Assert.areEqual((String) places.get('Maple'), request.get('Part'), 'and so is the location');
        refused('refused', 'already', sent('Dana', asking('Maple', 'Sam')), 'the same request again');
    }

    // Someone else changing access, whether they hold the lock or took the next place in the record, is said in Kvell's own words.
    @IsTest
    static void someoneElseChangingAccessIsSaidInKvellsWords() {
        moveOver();
        Assert.areEqual(true, sent('Dana', asking('Maple', 'Sam')).get('ok'), 'the entry at the first place');
        String before = everything();
        Map<String, Object> busy = new Map<String, Object>{ 'ok' => false, 'kind' => 'refused', 'message' => KvellAccessStore.BUSY };
        KvellAccessStore.busyInTest = true;
        Assert.areEqual(busy, sent('Casey', removing('Blake')), 'the lock is held');
        KvellAccessStore.busyInTest = false;
        KvellAccessStore.takenInTest = true;
        Assert.areEqual(busy, sent('Casey', removing('Blake')), 'the place is taken');
        KvellAccessStore.takenInTest = false;
        Assert.areEqual(before, everything(), 'nothing has changed');
        Assert.areEqual(true, sent('Casey', removing('Blake')).get('ok'), 'and then it is made');
    }

    // Ending access that had already run out changes no answer, but its share goes in the same save.
    @IsTest
    static void aShareLeftByAccessThatRanOutGoes() {
        meet();
        Map<String, Object> center = usual();
        ((Map<String, Object>) ((List<Object>) center.get('letIns'))[0]).put('To', KvellTestAccess.day(-1));
        moveOver(center);
        insert new Kvell_Center__Share(ParentId = places.get('Birch'), UserOrGroupId = idOf('Blake'), RowCause = 'Chosen__c', AccessLevel = 'Edit');
        Map<String, Object> ended = sent('Casey', new Map<String, Object>{ 'do' => 'end', 'letIn' => ((Map<String, Object>) ((List<Object>) center.get('letIns'))[0]).get('Id') });
        Assert.areEqual(true, ended.get('ok'), String.valueOf(ended));
        Assert.isNull(ended.get('id'), 'it made nothing');
        Assert.isFalse(KvellTestAccess.shares().contains('Birch Blake Chosen__c Edit'), 'its share is gone');
    }

    // ---------- removing someone ----------

    // The first save is the whole refusal, of every sign-in: no access, no share of any reason, no department owned. The second takes Kvell's own two permission sets and no other.
    @IsTest
    static void removingSomeoneTakesEverySignIn() {
        meet();
        update new Kvell_Center__c(Id = places.get('Cedar'), OwnerId = idOf('Bo'));
        KvellTestAccess.moveOver(usual()); // Cedar is still Bo's
        update new List<Kvell_Center__c>{ new Kvell_Center__c(Id = places.get('Maple')), new Kvell_Center__c(Id = places.get('Birch')) };
        KvellAccessShares.match(new Set<Id>(places.values()), new Set<Id>());
        insert new List<Kvell_Center__Share>{
            new Kvell_Center__Share(ParentId = places.get('Cedar'), UserOrGroupId = idOf('Blake'), RowCause = 'Manual', AccessLevel = 'Read'),
            new Kvell_Center__Share(ParentId = places.get('Birch'), UserOrGroupId = idOf('Bo'), RowCause = 'Every_Kvell_Admin__c', AccessLevel = 'Edit')
        };
        Assert.areEqual(new Set<String>{ 'Birch', 'Cedar' }, KvellTestAccess.seen(people.get('Blake')), 'what Salesforce shows before');

        Test.startTest();
        Map<String, Object> removed = sent('Casey', removing('Blake'));
        Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
        Integer queries = Limits.getQueries();
        // The first save alone.
        Assert.areEqual(new Set<String>{ 'Maple Dana Chosen__c Edit', 'Birch Dana Chosen__c Edit' }, KvellTestAccess.shares(), 'no share names either sign-in');
        Assert.areEqual(KvellTestAccess.queue(), [SELECT OwnerId FROM Kvell_Center__c WHERE Id = :places.get('Cedar')].OwnerId, 'the department Bo owned is the queue\'s');
        Assert.isTrue(KvellTestAccess.seen(people.get('Blake')).isEmpty(), 'Salesforce shows him nothing');
        for (String first : new List<String>{ 'Blake', 'Bo' }) {
            System.runAs(people.get(first)) {
                KvellAccessStore.letGo();
                Assert.isTrue(KvellAccessStore.opens().isEmpty(), first + ' opens nothing');
            }
        }
        Assert.isTrue(sets('Blake').contains('Kvell_Admin') && sets('Bo').contains('Kvell_Overseer'), 'the permission sets are the second save\'s');
        Test.stopTest();

        Assert.areEqual(new Set<String>{ COPY }, sets('Blake'), 'Kvell\'s own is taken, and no other');
        Assert.isTrue(sets('Bo').isEmpty(), 'both of Kvell\'s, from the other sign-in');
        Assert.isTrue(sets('Sam').contains('Kvell_Admin') && sets('Casey').contains('Kvell_Admin'), 'nobody else\'s');
        List<Object> entries = entries();
        Assert.areEqual('["removed"]', whats(entries), 'one entry');
        Assert.areEqual((String) idOf('Blake'), ((Map<String, Object>) entries[0]).get('User'), 'of whom');
        Map<String, Map<String, Object>> left = left();
        Assert.areEqual(new Set<String>{ 'Blake', 'Bo' }, left.keySet(), 'of whom something is left');
        Assert.areEqual(new Map<String, Object>{ 'sets' => false, 'shares' => false, 'group' => false, 'reads' => new List<Object>{ 'Kvell Example Copy' }, 'on' => true }, left.get('Blake'), 'what is left is said');
        Assert.areEqual(new Map<String, Object>{ 'sets' => false, 'shares' => false, 'group' => false, 'reads' => new List<Object>(), 'on' => true }, left.get('Bo'), 'of each sign-in');
        Assert.areEqual(KvellLocations.NONE_TO_OPEN, refusalOf('page', 'Blake'), 'he is told he has no access');
        System.debug(LoggingLevel.INFO, 'A removal: ' + queries + ' queries');
    }

    // The job that takes the permission sets fails; the page says so, and finishing takes them, from that person alone.
    @IsTest
    static void aFailedPermissionSetJobIsFinished() {
        meet();
        moveOver(without(new Set<String>{ 'Blake', 'Bo', 'Sam' })); // Sam is on the way back: given Kvell Admin again, still removed
        Set<Id> blakes = new Set<Id>{ idOf('Blake'), idOf('Bo') };
        KvellAccessStore.busyInTest = true;
        takeSets(blakes);
        KvellAccessStore.busyInTest = false;
        String text = [SELECT Body_1__c FROM Kvell_Access__c].Body_1__c;
        KvellTestAccess.keepText('Maple');
        takeSets(blakes); // nor while nobody can say who is removed
        KvellTestAccess.keepText(text);
        Assert.areEqual(new Set<String>{ 'Kvell_Admin', COPY }, sets('Blake'), 'the job took nothing');

        Test.startTest(); // its own count of queries
        Map<String, Map<String, Object>> left = left();
        Assert.isTrue(left.get('Blake').get('sets') == true && left.get('Bo').get('sets') == true, 'and the page says so, of each sign-in: ' + left);
        finish('Casey', idOf('Blake'));
        Test.stopTest();
        Assert.areEqual(new Set<String>{ COPY }, sets('Blake'), 'taken now');
        Assert.isTrue(sets('Bo').isEmpty(), 'and from the other sign-in');
        Assert.areEqual(new Set<String>{ 'Kvell_Admin' }, sets('Sam'), 'someone else removed keeps theirs');
        left = left();
        Assert.areEqual(false, left.get('Blake').get('sets'), 'the page says it no more');
        Assert.areEqual(true, left.get('Sam').get('sets'), 'but of the other, still');
    }

    // Someone let back in before the job runs keeps their permission sets, and finish takes none from someone who isn't removed.
    @IsTest
    static void someoneLetBackInKeepsTheirSets() {
        moveOver();
        takeSets(new Set<Id>{ idOf('Blake'), idOf('Sam') });
        Assert.areEqual(new Set<String>{ 'Kvell_Admin', COPY }, sets('Blake'), 'he isn\'t removed any more');
        Test.startTest();
        finish('Casey', idOf('Blake'));
        finish('Casey', null);
        finish('Casey', 'nobody');
        Test.stopTest();
        Assert.areEqual(new Set<String>{ 'Kvell_Admin', COPY }, sets('Blake'), 'nor does finishing take them');
        Assert.areEqual(new Set<String>{ 'Kvell_Admin' }, sets('Sam'), 'nor anyone\'s');
        Assert.areEqual(RIGHT, KvellTestAccess.shares(), 'the shares are as they should be');
    }

    // ---------- taking a name out ----------

    /** Blake removed by both sign-ins, the other one later, with nothing of Kvell's left to him; his name taken out too, or not yet. */
    private static void moveOverWithoutBlake(Boolean isErased) {
        meet();
        Map<String, Object> center = without(new Set<String>{ 'Blake', 'Bo' });
        for (Integer i = 1; i < 3 && isErased; i++) ((Map<String, Object>) ((List<Object>) center.get('users'))[i]).put('Erased', true);
        moveOver(center);
        takeSets(new Set<Id>{ idOf('Blake'), idOf('Bo') });
        Integer place = 0;
        for (String first : new List<String>{ 'Blake', 'Bo' }) {
            KvellTestAccess.past('insert', new Kvell_Access_Entry__c(Seq__c = place, What__c = 'removed', User__c = idOf(first), Body__c = JSON.serialize(new Map<String, Object>{
                'At' => '2026-12-0' + (place + 1) + 'T15:00:00.000Z', 'By' => idOf('Casey'), 'What' => 'removed', 'User' => idOf(first)
            })));
            place++;
        }
    }

    private static Map<String, Object> takingOut(String first) {
        return new Map<String, Object>{ 'do' => 'eraseName', 'user' => idOf(first) };
    }

    // A super admin takes out the name of someone removed: every sign-in of theirs is marked, one entry says so by their id, and any set given again since goes.
    @IsTest
    static void aNameIsTakenOutOfEverySignIn() {
        moveOverWithoutBlake(false);
        account(new PermissionSetAssignment(AssigneeId = idOf('Bo'), PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'].Id), 'insert');
        Test.startTest(); // its own count of queries
        refused('refused', 'gone', sent('Casey', takingOut('Sam')), 'someone who is still here');
        refused('refused', 'notAllowed', sent('Dana', takingOut('Blake')), 'by someone in charge of a department');
        Map<String, Object> answer = sent('Casey', takingOut('Blake'));
        Test.stopTest();
        Assert.areEqual(new Map<String, Object>{ 'ok' => true, 'alone' => false, 'id' => null }, answer, 'taken out');
        Object users = ((Map<String, Object>) JSON.deserializeUntyped([SELECT Body_1__c FROM Kvell_Access__c].Body_1__c)).get('users');
        for (String first : new List<String>{ 'Dana', 'Blake', 'Bo', 'Sam', 'Casey', 'Robin' }) {
            Boolean isTheirs = first == 'Blake' || first == 'Bo';
            Assert.areEqual(isTheirs ? true : null, byField(users, 'Id', idOf(first)).get('Erased'), first);
            Assert.areEqual(isTheirs, byField(users, 'Id', idOf(first)).get('Removed'), first + ' is as they were');
        }
        List<Object> entries = entries();
        Assert.areEqual('["removed","removed","erasedName"]', whats(entries), 'one entry more');
        Assert.areEqual((String) idOf('Blake'), ((Map<String, Object>) entries[2]).get('User'), 'of whom');
        Assert.isFalse(JSON.serialize(entries[2]).contains('Example'), 'by no name');
        Assert.isTrue(sets('Bo').isEmpty(), 'Kvell\'s permission set is taken again');
    }

    // Their name is on none of the page, for a super admin or anyone who may ask; only the day they were last removed tells them apart.
    @IsTest
    static void aNameTakenOutIsNowhereOnThePage() {
        moveOverWithoutBlake(true);
        account(new PermissionSetAssignment(AssigneeId = idOf('Bo'), PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Overseer'].Id), 'insert');
        KvellTestAccess.past('update', new Kvell_Access__c(Id = [SELECT Id FROM Kvell_Access__c].Id, Seen_Past__c = JSON.serialize(new Map<String, Object>{
            'At' => Datetime.newInstanceGmt(2026, 12, 23, 6, 0, 0), 'Day' => '2026-12-23', 'People' => 1,
            'Most' => new List<Object>{ new Map<String, Object>{ 'User' => idOf('Blake'), 'Count' => 1, 'First' => new List<Id>{ places.get('Birch') } } }
        })));
        Test.startTest(); // its own count of queries
        Map<String, Object> page = page('Casey');
        Map<String, Object> asking = page('Dana');
        Test.stopTest();
        for (Map<String, Object> seen : new List<Map<String, Object>>{ page, asking }) {
            String text = JSON.serialize(seen);
            Assert.isFalse(text.contains('Blake Example') || text.contains('Bo Example') || text.contains('kvell.blake@') || text.contains('kvell.bo@'), 'neither name, nor an email');
            for (String first : new List<String>{ 'Blake', 'Bo' }) {
                Assert.areEqual(
                    new Map<String, Object>{ 'id' => (String) idOf(first), 'name' => null, 'standing' => 'removed', 'erased' => true, 'removedAt' => '2026-12-02T15:00:00.000Z' },
                    byField(seen.get('people'), 'id', idOf(first)), 'the later of the two days, for each'
                );
            }
        }
        Map<String, Object> seesAll = (Map<String, Object>) salesforceOf(page).get('seesAll');
        Map<String, Object> most = (Map<String, Object>) ((List<Object>) ((Map<String, Object>) salesforceOf(page).get('seenPast')).get('most'))[0];
        Assert.isTrue(byField(seesAll.get('people'), 'id', idOf('Bo')).get('name') == null, 'still counted among those Salesforce shows everything');
        Assert.isTrue(most.get('id') == (String) idOf('Blake') && most.get('name') == null, 'and too much');
    }

    // Given Kvell Admin again, they can be asked for, by name, and it says the name was taken out. It can be taken out again; once it is out, and they can't sign in, no more.
    @IsTest
    static void someoneGivenKvellAdminAgainIsNamedToAskFor() {
        moveOverWithoutBlake(true);
        refusedAsOut(sent('Casey', takingOut('Blake')));
        account(new PermissionSetAssignment(AssigneeId = idOf('Bo'), PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'].Id), 'insert');
        Test.startTest(); // its own count of queries
        Object given = page('Casey').get('people');
        Map<String, Object> bo = byField(given, 'id', idOf('Bo'));
        Assert.areEqual('Bo Example', bo.get('name'), 'the sign-in that can sign in');
        Assert.isTrue(bo.get('erased') == true && bo.get('standing') == 'removed', 'still removed, their name taken out: ' + bo);
        Assert.isTrue(byField(given, 'id', idOf('Blake')).get('name') == null, 'and the one that can\'t');
        Assert.areEqual(true, sent('Casey', takingOut('Blake')).get('ok'), 'taken out again');
        Test.stopTest();
    }

    private static void refusedAsOut(Map<String, Object> answer) {
        Assert.areEqual(new Map<String, Object>{ 'ok' => false, 'kind' => 'refused', 'why' => 'already', 'message' => 'Their name was taken out already. Nothing was saved.' }, answer, 'out already');
    }

    // A position's title may not hold the full name of anyone on the page.
    @IsTest
    static void aTitleNamesNobody() {
        moveOver();
        Test.startTest(); // its own count of queries
        Map<String, Object> adding = new Map<String, Object>{ 'do' => 'addPosition', 'part' => DIVISION, 'title' => 'For sam  EXAMPLE\'s rooms' };
        refused('refused', 'namesSomeone', sent('Casey', adding), 'a full name');
        adding.put('title', 'Sam');
        Assert.areEqual(true, sent('Casey', adding).get('ok'), 'one word is no full name');
        Test.stopTest();
    }

    // A share Salesforce won't delete never undoes the removal: it is named until a later run takes it.
    @IsTest
    static void aShareLeftBehindIsNamedUntilItGoes() {
        moveOver();
        KvellAccessShares.refusedInTest = idOf('Blake');
        Test.startTest(); // its own count of queries
        Assert.areEqual(true, sent('Casey', removing('Blake')).get('ok'), 'the removal is saved');
        Assert.isTrue(KvellTestAccess.shares().contains('Birch Blake Chosen__c Edit'), 'the share is still there');
        Map<String, Map<String, Object>> left = left();
        Assert.areEqual(true, left.get('Blake').get('shares'), 'which the page says');
        Assert.areEqual(false, left.get('Bo').get('shares'), 'of that sign-in alone');
        KvellAccessShares.refusedInTest = null;
        Test.stopTest();
        KvellTestAccess.run(false);
        Assert.areEqual(false, left().get('Blake').get('shares'), 'and says no more once it is gone');
    }

    // Kvell's permission through a group is named, and never taken.
    @IsTest
    static void aPermissionThroughAGroupIsNamed() {
        meet();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            PermissionSetGroup g = new PermissionSetGroup(DeveloperName = 'Kvell_Example', MasterLabel = 'Kvell Example');
            insert g;
            insert new PermissionSetGroupComponent(PermissionSetGroupId = g.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'].Id);
            Test.calculatePermissionSetGroup(g.Id);
            insert new PermissionSetAssignment(AssigneeId = idOf('Sam'), PermissionSetGroupId = g.Id);
        }
        moveOver(without(new Set<String>{ 'Sam' }));
        takeSets(new Set<Id>{ idOf('Sam') });
        Assert.isTrue(sets('Sam').isEmpty(), 'the one given by itself is taken');
        Assert.areEqual(1, [SELECT COUNT() FROM PermissionSetAssignment WHERE AssigneeId = :idOf('Sam') AND PermissionSetGroupId != null], 'the group is left');
        Map<String, Object> left = left().get('Sam');
        Assert.areEqual(true, left.get('group'), 'and named: ' + left);
        Assert.areEqual(false, left.get('sets'), 'with nothing to try again: ' + left);
    }

    // ---------- a center after five years ----------

    /** As many requests as may ever wait, super admins' own last hundred too (access-changes.md, tooMany). */
    private static final Integer MOST_WAITING = 400;

    /** An id no record has, of the kind this prefix is, as Salesforce writes one. */
    private static String madeId(String prefix, Integer n) {
        return (String) Id.valueOf(prefix + String.valueOf(n).leftPad(12, '0'));
    }

    /** As many of everything as the design's page allows for, and 336,000 characters in all. */
    private static Map<String, Object> fiveYears() {
        String userPrefix = User.SObjectType.getDescribe().getKeyPrefix();
        String location = Kvell_Center__c.SObjectType.getDescribe().getKeyPrefix();
        Map<String, Object> center = usual();
        List<Object> parts = (List<Object>) center.get('parts');
        for (Integer i = 0; i < 64; i++) parts.add(KvellTestAccess.part(madeId(location, i + 1), i < 8 ? null : madeId(location, Math.mod(i, 8) + 1)));
        List<Object> users = (List<Object>) center.get('users');
        for (Integer i = 0; i < 794; i++) users.add(new Map<String, Object>{ 'Id' => madeId(userPrefix, i + 1), 'Person' => String.valueOf(i).leftPad(32, 'p'), 'Super' => false, 'Removed' => i >= 294 });
        List<Object> positions = (List<Object>) center.get('positions');
        for (Integer i = 0; i < 119; i++) {
            List<Object> holders = new List<Object>();
            for (Integer h = 0; h < 5; h++) holders.add(new Map<String, Object>{ 'User' => madeId(userPrefix, i + h + 1), 'From' => '2026-12-01', 'To' => null });
            positions.add(new Map<String, Object>{ 'Id' => String.valueOf(i).leftPad(32, 'h'), 'Part' => madeId(location, Math.mod(i, 64) + 1), 'Title' => 'Director', 'Holders' => holders });
        }
        List<Object> letIns = (List<Object>) center.get('letIns');
        for (Integer i = 0; i < 1300; i++) {
            letIns.add(new Map<String, Object>{ 'Id' => String.valueOf(i).leftPad(32, 'l'), 'User' => madeId(userPrefix, Math.mod(i, 294) + 1), 'Part' => madeId(location, Math.mod(i, 64) + 1), 'From' => '2026-12-01', 'To' => '2026-12-31' });
        }
        List<Object> requests = (List<Object>) center.get('requests');
        for (Integer i = 0; i < 20; i++) requests.add(waiting(i));
        center.put('Note', '');
        center.put('Note', 'x'.repeat(336000 - JSON.serialize(center).length()));
        return center;
    }

    /** The request at this place: a let-in or a move, by turns, that a super admin may say yes to, so every check of it is made. */
    private static Map<String, Object> waiting(Integer i) {
        Map<String, Object> request = new Map<String, Object>{ 'Id' => String.valueOf(i).leftPad(32, 'q'), 'AskedBy' => (String) idOf('Dana'), 'AskedAt' => '2026-12-23T19:04:00.000Z' };
        if (Math.mod(i, 2) == 0) {
            request.putAll(new Map<String, Object>{ 'Want' => 'letIn', 'Part' => DIVISION, 'User' => (String) idOf('Sam'), 'From' => KvellTestAccess.day(0) });
        } else {
            request.putAll(new Map<String, Object>{ 'Want' => 'place', 'Part' => (String) places.get('Maple'), 'Under' => (String) places.get('Birch') });
        }
        return request;
    }

    /**
     * The five-year center kept, by the store, across its fields, with all there can be beside it: as many requests waiting as may, as
     * many and as long entries as the page gives at once, and 500 people Salesforce shows too much.
     */
    private static void keepFiveYears() {
        moveOver();
        KvellAccessStore.lock();
        Map<String, Object> center = fiveYears();
        for (Integer i = 20; i < MOST_WAITING; i++) ((List<Object>) center.get('requests')).add(waiting(i));
        center.put('record', new List<Object>{ new Map<String, Object>{ 'What' => 'asked' } });
        KvellAccessStore.save(center);

        Integer length = KvellAccessStore.mostText / KvellAccessStore.mostEntries;
        List<SObject> entries = new List<SObject>();
        for (Integer i = 1; i <= KvellAccessStore.mostEntries; i++) {
            Map<String, Object> entry = waiting(i);
            entry.remove('Id');
            entry.putAll(new Map<String, Object>{ 'What' => 'asked', 'At' => '2026-12-23T19:04:00.000Z', 'By' => (String) idOf('Dana'), 'Note' => '' });
            entry.put('Note', 'x'.repeat(length - JSON.serialize(entry).length()));
            entries.add(new Kvell_Access_Entry__c(Seq__c = i, What__c = 'asked', Body__c = JSON.serialize(entry)));
        }
        KvellTestAccess.past('insert', entries);

        String userPrefix = User.SObjectType.getDescribe().getKeyPrefix();
        List<Object> most = new List<Object>();
        for (Integer i = 0; i < 500; i++) most.add(new Map<String, Object>{ 'User' => madeId(userPrefix, i + 1), 'Count' => 60, 'First' => places.values() });
        KvellTestAccess.past('update', new Kvell_Access__c(Id = [SELECT Id FROM Kvell_Access__c].Id, Seen_Past__c = JSON.serialize(new Map<String, Object>{
            'At' => Datetime.newInstanceGmt(2026, 12, 23, 6, 0, 0), 'Day' => '2026-12-23', 'People' => 500, 'Most' => most
        })));
    }

    private static void logUsed(String what) {
        System.debug(LoggingLevel.INFO, what + ': heap at its end ' + Limits.getHeapSize() + ', CPU ' + Limits.getCpuTime() + ', queries ' + Limits.getQueries());
    }

    // The page of a center that size fits what Salesforce gives one call: past its memory or its time, this fails by itself.
    @IsTest
    static void thePageOfALargeCenterFits() {
        keepFiveYears();
        Map<String, Object> page;
        Test.startTest(); // its own limits
        Integer heap;
        System.runAs(people.get('Casey')) {
            page = KvellPeople.page();
            heap = Limits.getHeapSize();
        }
        logUsed('The page of a large center');
        Assert.isTrue(heap <= 5000000, 'over 5 MB of the 6 a call may hold, with the answer still to be written out: ' + heap);
        Assert.isTrue(Limits.getQueries() <= 60, Limits.getQueries() + ' queries');
        Test.stopTest();
        Assert.areEqual(800, ((List<Object>) page.get('users')).size(), 'every user');
        List<Object> requests = (List<Object>) page.get('requests');
        Assert.areEqual(MOST_WAITING, requests.size(), 'every request');
        for (Object one : requests) Assert.areEqual('yes', ((Map<String, Object>) one).get('may'), 'each asked about');
        Assert.areEqual(500, ((List<Object>) page.get('record')).size(), 'the newest entries');
        Map<String, Object> salesforce = salesforceOf(page);
        Assert.areEqual(501, salesforce.get('entries'), 'of how many');
        Assert.areEqual(500, ((List<Object>) ((Map<String, Object>) salesforce.get('seenPast')).get('most')).size(), 'everyone Salesforce shows too much');
    }

    // Who opens every part there, for whoever is in charge at the top: asked of the records themselves, as no test can make that many real accounts.
    @IsTest
    static void whoOpensEveryPartOfALargeCenterFits() {
        meet();
        Map<String, Object> center = fiveYears();
        List<Object> parts = (List<Object>) center.get('parts');
        for (Object one : parts) {
            Map<String, Object> part = (Map<String, Object>) one;
            if (part.get('Under') == null && !DIVISION.equals((String) part.get('Id'))) part.put('Under', DIVISION);
        }
        Test.startTest(); // its own limits
        Integer before = Limits.getHeapSize();
        List<Object> found = KvellPeople.openers(center, parts, '2026-12-23');
        Integer heap = Limits.getHeapSize() - before;
        logUsed('Who opens every part of a large center');
        Assert.isTrue(heap <= 2000000, 'over 2 MB more of the 6 a call may hold: ' + heap);
        Assert.isTrue(Limits.getCpuTime() <= 5000, 'over half the time a call may take: ' + Limits.getCpuTime());
        Test.stopTest();
        Assert.areEqual(parts.size(), found.size(), 'every part');
        Integer people = 0;
        for (Object one : found) people += ((List<Object>) ((Map<String, Object>) one).get('people')).size();
        Assert.isTrue(people > 3000, 'as many as the design\'s page allows for: ' + people);
    }

    // And so does a removal there.
    @IsTest
    static void aRemovalInALargeCenterFits() {
        keepFiveYears();
        Map<String, Object> removed;
        Test.startTest(); // its own limits
        System.runAs(people.get('Casey')) {
            removed = KvellPeople.change(JSON.serialize(removing('Blake')));
        }
        logUsed('A removal in a large center');
        Assert.isTrue(Limits.getQueries() <= 40, Limits.getQueries() + ' queries');
        Test.stopTest();
        Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
        Assert.areEqual(new Set<String>{ 'Maple Dana Chosen__c Edit', 'Birch Dana Chosen__c Edit' }, KvellTestAccess.shares(), 'their shares are gone');
    }
}
