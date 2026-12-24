/**
 * The way back in (KvellWayBack; docs/engineering/access-move.md), for a center moved over where no super admin can sign in, or whose
 * access records are lost: refused for everyone it should be, refused while one super admin can sign in, used once, and a copy that is
 * behind opens nothing. That the copy is the records after every change is KvellAccessDoorCasesTest's to prove too, case by case.
 *
 * Maple and Birch are under one division. Dana is in charge of it, Sam is let in to Birch, Casey and Robin are the super admins, Blake was
 * removed, and Jordan holds Kvell Admin and is no user yet. Riley runs the account and has nothing in Kvell. Every name is invented.
 */
@IsTest
private class KvellWayBackTest {
    private static final String DIVISION = 'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1';
    private static final String AT = '2026-12-23T19:04:00.000Z';

    private static Map<String, Id> places = new Map<String, Id>();
    private static Map<String, User> people = new Map<String, User>();
    private static Map<String, String> usernames = new Map<String, String>();

    @TestSetup
    static void twoLocationsAndSevenPeople() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Dana', 'Sam', 'Casey', 'Robin', 'Blake', 'Jordan' }) KvellTestAccess.person(first, new List<String>{ 'Kvell_Admin' }, null);
            KvellTestMove.runner('Riley', new List<String>());
        }
        for (String name : new List<String>{ 'Maple Example', 'Birch Example' }) KvellTestLocations.forPeopleChosen(name, KvellTestAccess.ZONE);
    }

    /** Who and what was made, and the way back in as it will be once a center can be moved. */
    private static void meet() {
        places = KvellTestAccess.locations();
        people = KvellTestAccess.people();
        for (User one : [SELECT FirstName, Username FROM User WHERE Id IN :people.values()]) usernames.put(one.FirstName, one.Username);
        KvellMove.movesInTest = true;
    }

    private static String idOf(String first) {
        return (String) people.get(first).Id;
    }

    /** What Blake had is still there in his name, as no removal would leave it. */
    private static Map<String, Object> usual() {
        List<Object> users = new List<Object>();
        for (String first : new List<String>{ 'Dana', 'Sam', 'Casey', 'Robin', 'Blake' }) users.add(KvellTestAccess.user(people.get(first).Id, first == 'Casey' || first == 'Robin'));
        Map<String, Object> blake = (Map<String, Object>) users[4];
        blake.put('Removed', true);
        blake.put('Erased', true);
        Map<String, Object> center = KvellTestAccess.center(
            new List<Object>{ KvellTestAccess.part(DIVISION, null), KvellTestAccess.part(places.get('Maple'), DIVISION), KvellTestAccess.part(places.get('Birch'), DIVISION) },
            users,
            new List<Object>{ KvellTestAccess.position(DIVISION, people.get('Dana').Id, KvellTestAccess.day(-30), null) },
            new List<Object>{
                KvellTestAccess.letIn(places.get('Birch'), people.get('Sam').Id, KvellTestAccess.day(-30), KvellTestAccess.day(0)),
                KvellTestAccess.letIn(places.get('Maple'), people.get('Blake').Id, KvellTestAccess.day(-30), null)
            }
        );
        center.put('requests', new List<Object>{
            new Map<String, Object>{ 'Id' => 'q1', 'Want' => 'letIn', 'Part' => places.get('Maple'), 'User' => idOf('Sam'), 'From' => KvellTestAccess.day(0), 'AskedBy' => idOf('Dana'), 'AskedAt' => AT }
        });
        return center;
    }

    private static void moveOver() {
        meet();
        KvellTestAccess.moveOver(usual());
    }

    /** What a new call would find. */
    private static void fresh() {
        KvellAccessStore.moved = null;
        KvellAccessStore.letGo();
    }

    /** Turned off in Salesforce, apart from the records a test has saved, as Salesforce asks. */
    private static void freeze(String first) {
        freeze(first, true);
    }

    /** The same, or, for false, turned on again. */
    private static void freeze(String first, Boolean isFrozen) {
        UserLogin login = [SELECT Id FROM UserLogin WHERE UserId = :idOf(first)];
        login.IsFrozen = isFrozen;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            KvellTestAccess.plainly('update', login);
        }
    }

    /** One change to access, as a screen sends it, which must be made. */
    private static void change(String first, Map<String, Object> change) {
        fresh();
        System.runAs(people.get(first)) {
            Map<String, Object> answer = KvellPeople.change(JSON.serialize(change));
            Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        }
    }

    /** Why this person's running it did nothing; null when it did something. */
    private static String refusalOf(String first, Boolean putsBack, String username) {
        fresh();
        String said;
        System.runAs(people.get(first)) {
            try {
                if (putsBack) KvellWayBack.putBack(username);
                else KvellWayBack.nameSuperAdmin(username);
            } catch (KvellWayBack.RefusedException e) {
                said = e.getMessage();
            }
        }
        fresh();
        return said;
    }

    /** Refused in these words, with nothing at all changed. */
    private static void refused(String words, String first, Boolean putsBack, String username, String what) {
        String before = kept();
        Assert.areEqual(words, refusalOf(first, putsBack, username), what);
        Assert.areEqual(before, kept(), what + ': something was changed');
    }

    private static void done(Boolean putsBack, String named, String what) {
        Assert.isNull(refusalOf('Riley', putsBack, usernames.get(named)), what);
        KvellTestAccess.assertCopied(true, what);
    }

    /** All that is kept of who has access, and the copy. */
    private static String kept() {
        return JSON.serialize(new List<Object>{
            [SELECT Body_1__c FROM Kvell_Access__c], [SELECT Seq__c, Body__c FROM Kvell_Access_Entry__c ORDER BY Seq__c], [SELECT Copy_1__c, Copy_Place__c FROM Kvell_Move__c]
        });
    }

    private static List<Map<String, Object>> entries() {
        List<Map<String, Object>> found = new List<Map<String, Object>>();
        for (Kvell_Access_Entry__c one : [SELECT Body__c FROM Kvell_Access_Entry__c ORDER BY Seq__c]) found.add((Map<String, Object>) JSON.deserializeUntyped(one.Body__c));
        return found;
    }

    private static Map<String, Object> newest() {
        List<Map<String, Object>> all = entries();
        return all[all.size() - 1];
    }

    private static Map<String, Object> userOf(String first) {
        return KvellMay.heldOnce(KvellMay.records(KvellAccessStore.read().get('users'))).get(idOf(first));
    }

    /** Who opens each location today, as "Maple Dana". */
    private static Set<String> opened() {
        Map<String, Object> center = KvellAccessStore.read();
        Set<String> parts = new Set<String>();
        for (Id place : places.values()) parts.add((String) place);
        Map<String, Set<String>> open = KvellMay.whoOpens(KvellAccessNow.handedOver(center, KvellAccessNow.off(center)), parts, KvellAccessNow.day(center));
        Set<String> found = new Set<String>();
        for (String place : places.keySet()) for (String first : people.keySet()) if (open.get((String) places.get(place)).contains(idOf(first))) found.add(place + ' ' + first);
        return found;
    }

    /** The records lost, some way the triggers didn't see. */
    private static void lose() {
        Kvell_Access__c row = [SELECT Id FROM Kvell_Access__c];
        KvellTestAccess.past('delete', row);
    }

    // ---------- who may not ----------

    // Nobody uses it before a center can be moved: the same flag, asked before anything else.
    @IsTest
    static void nobodyUsesItOutsideATest() {
        moveOver();
        freeze('Casey');
        freeze('Robin');
        KvellMove.movesInTest = false;
        for (Boolean putsBack : new List<Boolean>{ false, true }) refused(KvellWayBack.NOT_YET, 'Riley', putsBack, usernames.get('Jordan'), 'puts back: ' + putsBack);
    }

    // Holding Kvell Admin, being a super admin or being in charge isn't enough: it takes someone who runs the account, looked up at that moment.
    @IsTest
    static void onlyWhoeverRunsTheAccountUsesIt() {
        moveOver();
        freeze('Casey');
        freeze('Robin');
        for (Boolean putsBack : new List<Boolean>{ false, true }) {
            for (String first : new List<String>{ 'Casey', 'Dana', 'Jordan' }) refused(KvellWayBack.NOT_THE_RUNNER, first, putsBack, usernames.get('Jordan'), first + ', puts back: ' + putsBack);
        }
        System.runAs(new User(Id = UserInfo.getUserId())) {
            update new User(Id = people.get('Riley').Id, ProfileId = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1].Id);
        }
        refused(KvellWayBack.NOT_THE_RUNNER, 'Riley', false, usernames.get('Jordan'), 'nor someone who ran it before');
    }

    // In a center not moved over there is nobody to name and nothing to put back.
    @IsTest
    static void aCenterNotMovedOverHasNoWayBack() {
        meet();
        for (Boolean putsBack : new List<Boolean>{ false, true }) refused(KvellWayBack.NOT_MOVED, 'Riley', putsBack, usernames.get('Jordan'), 'puts back: ' + putsBack);
    }

    // While someone else changes access it waits, and says so.
    @IsTest
    static void whileAccessIsChangedItSaysSo() {
        moveOver();
        KvellAccessStore.busyInTest = true;
        for (Boolean putsBack : new List<Boolean>{ false, true }) refused(KvellWayBack.BUSY, 'Riley', putsBack, usernames.get('Jordan'), 'puts back: ' + putsBack);
    }

    // ---------- naming ----------

    // While one super admin can sign in it says who and does nothing. Once none can it names one, says by whom, and can't be used again.
    @IsTest
    static void itNamesOneOnlyWhileNobodyElseCanAndOnce() {
        moveOver();
        String advice = 'can still sign in. If they have gone, turn their account off or freeze it in Salesforce first. Nothing was changed.';
        refused('Casey Example, Robin Example are super admins and ' + advice, 'Riley', false, usernames.get('Sam'), 'with two');
        freeze('Casey');
        refused('Robin Example is a super admin and ' + advice, 'Riley', false, usernames.get('Sam'), 'with one');
        freeze('Robin');
        Map<String, Object> before = KvellAccessStore.read();
        Set<String> opened = opened();

        Test.startTest(); // its own count of queries
        done(false, 'Sam', 'with none');
        Map<String, Object> entry = newest();
        Assert.isNotNull(entry.remove('At'), 'when');
        Assert.areEqual(new Map<String, Object>{ 'By' => idOf('Riley'), 'What' => 'named', 'User' => idOf('Sam'), 'Account' => 'salesforce', 'WayBack' => true }, entry, 'who, by whom, and from where');
        Assert.areEqual(true, userOf('Sam').get('Super'), 'a super admin');
        Assert.areEqual(opened, opened(), 'it opens nothing and closes nothing');
        Map<String, Object> after = KvellAccessStore.read();
        for (Object one : (List<Object>) before.get('users')) if (((Map<String, Object>) one).get('Id') == idOf('Sam')) ((Map<String, Object>) one).put('Super', true);
        Assert.areEqual(before, after, 'and nothing else is changed: the two who were lost are still there');
        refused('Sam Example is a super admin and ' + advice, 'Riley', false, usernames.get('Jordan'), 'used once');
        Test.stopTest();
    }

    // Every super admin is shown it at the top of the page until one says they have seen it, which is kept too. The one named can't, though the others are frozen.
    @IsTest
    static void itIsShownUntilItIsSeen() {
        moveOver();
        freeze('Casey');
        freeze('Robin');
        done(false, 'Sam', 'named');
        Test.startTest(); // its own count of queries
        System.runAs(people.get('Sam')) {
            Assert.areEqual(new List<Integer>{ 0 }, (List<Integer>) KvellPeople.page().get('toSee'), 'shown');
        }
        Map<String, Object> seen = new Map<String, Object>{ 'do' => 'seen', 'to' => 0 };
        fresh();
        System.runAs(people.get('Sam')) {
            Assert.areEqual('aboutYou', KvellPeople.change(JSON.serialize(seen)).get('why'), 'Casey and Robin haven\'t seen it, and may be turned on again');
        }
        freeze('Casey', false);
        change('Casey', seen);
        Assert.areEqual('seen', newest().get('What'), 'kept');
        KvellTestAccess.assertCopied(true, 'seen');
        Assert.isTrue(KvellAccessStore.toSee().isEmpty(), 'shown no more');
        Test.stopTest();
    }

    // Someone removed comes back as the same person with none of what was left in their name, known by it again; someone new begins with nothing.
    @IsTest
    static void someoneRemovedComesBackWithNothing() {
        moveOver();
        freeze('Casey');
        freeze('Robin');
        String person = (String) userOf('Blake').get('Person');
        done(false, 'Blake', 'someone removed');
        Assert.areEqual(new Map<String, Object>{ 'Id' => idOf('Blake'), 'Person' => person, 'Super' => true, 'Removed' => false }, userOf('Blake'), 'the same person');
        Assert.isTrue(newest().get('Back') == true && ((List<Object>) newest().get('LetIns')).size() == 1, 'and the entry says what went');
        Assert.areEqual(new Set<String>{ 'Maple Dana', 'Birch Dana', 'Birch Sam' }, opened(), 'he opens nothing');
        freeze('Blake');
        done(false, 'Jordan', 'someone new');
        Assert.areEqual(true, newest().get('NewPerson'), 'the entry says so');
        Assert.areEqual(new Set<String>{ 'Maple Dana', 'Birch Dana', 'Birch Sam' }, opened(), 'and opens nothing');
    }

    // Only an account that can sign in to Kvell can be named.
    @IsTest
    static void whoeverCanNotSignInIsNotNamed() {
        moveOver();
        for (String first : new List<String>{ 'Casey', 'Robin', 'Sam' }) freeze(first);
        for (String username : new List<String>{ null, '', '  ', 'nobody@example.invalid', idOf('Jordan') }) refused(KvellWayBack.NO_SUCH_ACCOUNT, 'Riley', false, username, 'named ' + username);
        Test.startTest(); // its own count of queries
        for (String first : new List<String>{ 'Sam', 'Casey', 'Riley' }) refused(first + ' Example' + KvellWayBack.CANT_SIGN_IN, 'Riley', false, usernames.get(first), first);
        Test.stopTest();
    }

    // ---------- the records lost ----------

    // Records that can be read are never written over, and with no copy that can be read nothing is put back.
    @IsTest
    static void onlyWhatIsLostIsPutBackAndOnlyFromACopy() {
        moveOver();
        refused(KvellWayBack.READABLE, 'Riley', true, usernames.get('Jordan'), 'they can be read');
        KvellTestAccess.keepText('Maple');
        refused(KvellWayBack.NO_COPY, 'Riley', true, usernames.get('Jordan'), 'no copy yet');
        refused(KvellWayBack.UNREADABLE, 'Riley', false, usernames.get('Jordan'), 'nor is anyone named in them');
        insertCopy('{"zone":"Nowhere"}');
        refused(KvellWayBack.NO_COPY, 'Riley', true, usernames.get('Jordan'), 'a copy that can\'t be read');
    }

    private static void insertCopy(String text) {
        insertCopy(text, -1);
    }

    private static void insertCopy(String text, Integer place) {
        KvellMove.pastInTest = true;
        insert new Kvell_Move__c(Key__c = 'center', Copy_1__c = text, Copy_Place__c = place);
        KvellMove.pastInTest = false;
    }

    // Lost or not readable, they come back as they were at the last change, with an entry that says so; nobody is named while a super admin can sign in.
    @IsTest
    static void whatWasLostComesBackAsItWas() {
        moveOver();
        change('Casey', new Map<String, Object>{ 'do' => 'addPosition', 'part' => DIVISION, 'title' => 'Lead' });
        Map<String, Object> before = KvellAccessStore.read();
        lose();
        Assert.isTrue(opened().isEmpty(), 'nobody opens anything');
        refused('Jordan Example' + KvellWayBack.CANT_SIGN_IN, 'Riley', true, withoutKvell('Jordan'), 'the one named must be able to sign in, needed or not');
        Test.startTest(); // its own count of queries
        done(true, 'Sam', 'put back');
        Assert.areEqual(before, KvellAccessStore.read(), 'as they were');
        Assert.areEqual(2, entries().size(), 'one entry more');
        Map<String, Object> entry = newest();
        Assert.isNotNull(entry.remove('At'), 'when');
        Assert.areEqual(new Map<String, Object>{ 'By' => idOf('Riley'), 'What' => 'putBack', 'Account' => 'salesforce' }, entry, 'by whom, and not behind');
        Assert.areEqual(new List<Integer>{ 1 }, KvellAccessStore.toSee(), 'shown to every super admin');
        KvellTestAccess.keepText('{"zone":"America/New_York","users":"Sam"}');
        done(true, 'Sam', 'a list that is no list');
        Assert.areEqual(before, KvellAccessStore.read(), 'as they were again');
        Test.stopTest();
    }

    /** Takes Kvell Admin from this person; their username. */
    private static String withoutKvell(String first) {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            delete [SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :idOf(first) AND PermissionSet.Name = 'Kvell_Admin'];
        }
        return usernames.get(first);
    }

    // With no super admin left who can sign in, putting back names the one given, by the same rule.
    @IsTest
    static void puttingBackNamesOneWhenNobodyCanSignIn() {
        moveOver();
        change('Casey', new Map<String, Object>{ 'do' => 'addPosition', 'part' => DIVISION, 'title' => 'Lead' });
        freeze('Casey');
        freeze('Robin');
        lose();
        Test.startTest(); // its own count of queries
        done(true, 'Jordan', 'put back');
        List<Map<String, Object>> all = entries();
        Assert.areEqual(new List<Object>{ 'putBack', 'named' }, new List<Object>{ all[1].get('What'), all[2].get('What') }, 'both are said');
        Assert.areEqual(true, userOf('Jordan').get('Super'), 'the one named');
        Assert.areEqual(new Set<String>{ 'Maple Dana', 'Birch Dana', 'Birch Sam' }, opened(), 'everyone else as before');
        Test.stopTest();
    }

    // A copy that isn't at the newest entry opens nothing to anyone: everyone is removed, and only the one named can go on from there.
    @IsTest
    static void aCopyThatIsBehindOpensNothing() {
        KvellTestLocations.forPeopleChosen('Oak Example', KvellTestAccess.ZONE); // with no part, as if it was added past Kvell too
        moveOver();
        change('Casey', new Map<String, Object>{ 'do' => 'addPosition', 'part' => DIVISION, 'title' => 'Lead' });
        KvellTestAccess.past('insert', new Kvell_Access_Entry__c(Seq__c = 1, Body__c = '{"What":"removed"}', What__c = 'removed'));
        lose();
        Test.startTest(); // its own count of queries
        done(true, 'Dana', 'put back');
        assertOnlyDana(4);
        Assert.areEqual('putBack', new KvellMoveSince(KvellAccessStore.read()).newestAbout(idOf('Sam'), (String) places.get('Birch')).get('What'), 'which is why Sam opens Birch no more');
        Test.stopTest();
    }

    // The same with every entry gone too: a copy alone still says the center was moved over, and opens nothing.
    @IsTest
    static void aCopyAloneOpensNothing() {
        moveOver();
        change('Casey', new Map<String, Object>{ 'do' => 'addPosition', 'part' => DIVISION, 'title' => 'Lead' });
        lose();
        Kvell_Access_Entry__c only = [SELECT Id FROM Kvell_Access_Entry__c];
        KvellTestAccess.past('delete', only);
        refused(KvellWayBack.UNREADABLE, 'Riley', false, usernames.get('Dana'), 'nobody is named in records that are gone');
        Test.startTest(); // its own count of queries
        done(true, 'Dana', 'put back');
        assertOnlyDana(2);
        Test.stopTest();
    }

    // A name an erasure took out since the copy was made doesn't come back with it: not in a title or a part's name, nor as someone's own.
    @IsTest
    static void aCopyThatIsBehindBringsNoErasedNameBack() {
        meet();
        Map<String, Object> older = beforeAnErasure();
        insertCopy(JSON.serialize(older));
        // His name was taken out by another sign-in of his, Jordan's here, which the copy doesn't have yet.
        KvellTestAccess.past('insert', new List<SObject>{
            movedSinceErased(older), entry(1, new Map<String, Object>{ 'What' => 'erasedName', 'User' => idOf('Jordan'), 'Person' => KvellMay.records(older.get('users'))[4].get('Person') })
        });
        done(true, 'Dana', 'put back');
        assertNoErasedText();
        Assert.areEqual(true, userOf('Blake').get('Erased'), 'Blake\'s own');
        Assert.isFalse(userOf('Sam').containsKey('Erased'), 'and nobody else\'s');
    }

    // An erasure adds no entry, so a copy at the newest one's place may be from before it: no title or part's name comes back, and all else is as the copy has it.
    @IsTest
    static void aCopyThatIsNotBehindBringsNoErasedTextBack() {
        meet();
        Map<String, Object> older = beforeAnErasure();
        KvellMay.records(older.get('users'))[4].put('Removed', false); // let in again since his name was taken out
        insertCopy(JSON.serialize(older), 1);
        KvellTestAccess.past('insert', new List<SObject>{
            movedSinceErased(older), entry(1, new Map<String, Object>{ 'What' => 'erasedName', 'User' => idOf('Blake'), 'Person' => KvellMay.records(older.get('users'))[4].get('Person') })
        });
        done(true, 'Dana', 'put back');
        assertNoErasedText();
        Assert.isFalse(newest().containsKey('Behind'), 'it wasn\'t behind');
        Assert.isFalse(userOf('Blake').containsKey('Erased'), 'and he keeps the name he came back with');
        Assert.areEqual(false, userOf('Blake').get('Removed'), 'and his place');
    }

    /** The usual records as they were before a person was erased, whose name was in a title and a part's name, and before Blake's was taken out. */
    private static Map<String, Object> beforeAnErasure() {
        Map<String, Object> older = usual();
        KvellMay.records(older.get('parts'))[0].put('Name', 'Ana Example House');
        KvellMay.records(older.get('positions'))[0].put('Title', 'Ana Example');
        KvellMay.records(older.get('users'))[4].remove('Erased');
        return older;
    }

    /** The first entry, that said both, as that erasure left it. */
    private static Kvell_Access_Entry__c movedSinceErased(Map<String, Object> older) {
        return entry(0, new Map<String, Object>{
            'What' => 'moved', 'Parts' => new List<Object>{ new Map<String, Object>{ 'Id' => DIVISION, 'Name' => 'Former teacher House' } },
            'Positions' => new List<Object>{ new Map<String, Object>{ 'Id' => KvellMay.records(older.get('positions'))[0].get('Id'), 'Title' => 'Former teacher' } }
        });
    }

    private static void assertNoErasedText() {
        Map<String, Object> center = KvellAccessStore.read();
        Assert.areEqual('Former teacher House', KvellMay.heldOnce(KvellMay.records(center.get('parts'))).get(DIVISION).get('Name'), 'the part');
        Assert.areEqual('Former teacher', KvellMay.records(center.get('positions'))[0].get('Title'), 'the position');
    }

    private static Kvell_Access_Entry__c entry(Integer place, Map<String, Object> body) {
        return new Kvell_Access_Entry__c(Seq__c = place, Body__c = JSON.serialize(body), What__c = (String) body.get('What'));
    }

    /** Everyone else is removed with nothing left to them, Dana is the super admin and opens nothing, and each location has a part; the entries are so many, the last two Riley's. */
    private static void assertOnlyDana(Integer howMany) {
        Map<String, Object> center = KvellAccessStore.read();
        for (Map<String, Object> user : KvellMay.records(center.get('users'))) {
            Boolean isDana = idOf('Dana').equals(user.get('Id'));
            Assert.areEqual(isDana, user.get('Super'), 'a super admin: ' + user);
            Assert.areEqual(!isDana, user.get('Removed'), 'removed: ' + user);
        }
        Assert.areEqual(5, ((List<Object>) center.get('users')).size(), 'nobody is forgotten');
        Assert.areEqual(true, userOf('Blake').get('Erased'), 'a name taken out stays out');
        for (Map<String, Object> position : KvellMay.records(center.get('positions'))) Assert.isTrue(((List<Object>) position.get('Holders')).isEmpty(), 'a holder is left');
        Assert.isTrue(((List<Object>) center.get('letIns')).isEmpty() && ((List<Object>) center.get('requests')).isEmpty(), 'nothing else is left');
        Set<String> parts = new Set<String>();
        for (Map<String, Object> part : KvellMay.records(center.get('parts'))) parts.add((String) part.get('Id'));
        for (String place : places.keySet()) Assert.isTrue(parts.contains((String) places.get(place)), place + ' has no part');
        Assert.isTrue(opened().isEmpty(), 'someone opens something: ' + opened());
        List<Map<String, Object>> all = entries();
        Assert.areEqual(howMany, all.size(), 'the entries');
        Assert.isTrue('putBack'.equals(all[howMany - 2].get('What')) && all[howMany - 2].get('Behind') == true, 'it says it was behind');
        Assert.isTrue('named'.equals(all[howMany - 1].get('What')) && all[howMany - 1].get('Back') == true, 'and whom it named');
    }

    // ---------- the copy, and a day that passes ----------

    // A last day passes and the hourly job takes the share: nothing is saved in the records, and the copy is still what they are.
    @IsTest
    static void aLastDayThatPassesLeavesTheCopyAsItWas() {
        moveOver();
        change('Casey', new Map<String, Object>{ 'do' => 'addPosition', 'part' => DIVISION, 'title' => 'Lead' });
        KvellTestAccess.run(false);
        Assert.isTrue(opened().contains('Birch Sam'), 'on his last day');
        KvellAccessNow.atInTest = Datetime.now().addDays(1);
        Test.startTest(); // its own count of queries
        KvellTestAccess.run(false);
        Assert.isFalse(opened().contains('Birch Sam'), 'the day after');
        KvellTestAccess.assertCopied(true, 'after the job');
        Test.stopTest();
    }
}
