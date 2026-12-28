/**
 * Kinds of center moved over to People and access (KvellMove, KvellMoveFacts; docs/engineering/access-move.md, "Rehearsing it"): copies 1, 2,
 * 4 to 8, 10 and 11 there, copy 3 being KvellMoveSwitchTest's. What a move makes of its facts is KvellMayMoveTest's; these are about
 * Salesforce's own accounts, owners, shares, roles and permission sets being read as those facts. Every name is invented.
 */
@IsTest
private class KvellMoveCopiesTest {
    private static final List<String> ADMIN = new List<String>{ 'Kvell_Admin' };
    private static final List<String> BOTH = new List<String>{ 'Kvell_Admin', 'Kvell_Overseer' };

    /** Saves something of an account, apart from the records a test has saved, as Salesforce asks. */
    private static void account(String operation, SObject row) {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            KvellTestAccess.plainly(operation, row);
        }
    }

    private static void byHand(String first, String place, String level) {
        insert new Kvell_Center__Share(ParentId = KvellTestMove.places.get(place), UserOrGroupId = KvellTestMove.people.get(first).Id, RowCause = 'Manual', AccessLevel = level);
    }

    private static List<Object> placed(Map<String, String> said) {
        List<Object> found = new List<Object>();
        for (String at : said.keySet()) {
            found.add(new Map<String, Object>{ 'User' => KvellTestMove.idOf(at.substringBefore(' ')), 'Location' => (String) KvellTestMove.places.get(at.substringAfter(' ')), 'As' => said.get(at) });
        }
        return found;
    }

    private static Map<String, Object> userOf(String first) {
        for (Map<String, Object> user : KvellMay.records(KvellAccessStore.read().get('users'))) if (user.get('Id') == KvellTestMove.idOf(first)) return user;
        return null;
    }

    private static void assertHas(Set<String> found, List<String> wanted) {
        for (String one : wanted) Assert.isTrue(found.contains(one), one + ', of ' + found);
    }

    // Copy 1: one location and one admin, who runs the account too, and the account Kvell's mail runs as, which is asked about. They are the one super admin, by a tick; and their line of history can't be undone.
    @IsTest
    static void oneLocationAndOneAdmin() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            KvellTestMove.runner('Riley', ADMIN);
            KvellTestAccess.person('Mailbox', ADMIN, null);
        }
        KvellTestLocations.add('Maple Example', KvellTestAccess.ZONE);
        KvellTestMove.meet();
        KvellMoveFacts.mailInTest = KvellTestMove.people.get('Mailbox').Id;
        KvellTestMove.openAndLook();
        Assert.areEqual(new Set<String>{ 'keep Riley', 'keep Mailbox' }, KvellTestMove.asked(KvellTestMove.page()), 'the name is filled in, and nothing else is asked yet');
        Test.startTest(); // its own count of queries
        Map<String, Object> answers = new Map<String, Object>{ 'Keep' => KvellTestMove.each(new List<String>{ 'Riley', '-Mailbox' }) };
        KvellTestMove.answer(answers);
        Assert.areEqual(new Set<String>{ 'nameSuper' }, KvellTestMove.asked(KvellTestMove.page()), 'then a super admin');
        answers.put('Supers', KvellTestMove.each(new List<String>{ 'Riley' }));
        KvellTestMove.answer(answers);
        Assert.areEqual(new Set<String>{ 'one' }, KvellTestMove.asked(KvellTestMove.page()), 'then whether one is enough');
        answers.put('One', true);
        KvellTestMove.move(answers);
        Assert.areEqual(new Set<String>{ 'Maple Riley inCharge = inCharge' }, KvellTestMove.checked(KvellTestMove.page()), 'they open what they opened');
        Assert.areEqual(new List<Object>{ KvellTestMove.idOf('Mailbox') }, KvellAccessStore.read().get('leftOut'), 'and the mail account counts as nobody new');

        Id line = [SELECT Id FROM Kvell_Change__c WHERE Group__c = :KvellMove.GROUP_ID].Id;
        Map<String, Object> undone;
        KvellTestMove.fresh();
        System.runAs(KvellTestMove.people.get('Riley')) {
            undone = KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => line, 'location' => KvellTestMove.places.get('Maple') }));
        }
        Assert.areEqual(KvellMove.NOT_UNDONE, undone.get('message'), 'the move can\'t be undone');
        Test.stopTest();
    }

    // Copy 2: one location, several admins, nobody with the old permission. A super admin is named, and gains no location.
    @IsTest
    static void nobodyWithTheOldPermission() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Dana', 'Blake', 'Sam' }) KvellTestAccess.person(first, ADMIN, null);
            KvellTestMove.runner('Riley', ADMIN);
        }
        KvellTestLocations.add('Maple Example', KvellTestAccess.ZONE);
        KvellTestMove.meet();
        KvellTestMove.openAndLook();
        Test.startTest(); // its own count of queries
        Map<String, Object> answers = new Map<String, Object>{ 'Keep' => KvellTestMove.each(new List<String>{ '-Riley' }) };
        KvellTestMove.answer(answers);
        Assert.areEqual(new Set<String>{ 'nameSuper' }, KvellTestMove.asked(KvellTestMove.page()), 'somebody must be named');
        answers.put('Supers', KvellTestMove.each(new List<String>{ 'Dana', 'Blake' }));
        KvellTestMove.move(answers);
        Assert.areEqual(
            new Set<String>{ 'Maple Dana inCharge = inCharge', 'Maple Blake inCharge = inCharge', 'Maple Sam inCharge = inCharge' }, KvellTestMove.checked(KvellTestMove.page()), 'nobody\'s locations change'
        );
        Assert.isTrue(userOf('Dana').get('Super') == true && userOf('Sam').get('Super') == false, 'the two named, and no other');
        Test.stopTest();
    }

    // Copy 4: an owner who left, someone chosen who is no longer a Kvell admin, and a location nobody opens. Each is named, and none stops the move.
    @IsTest
    static void peopleWhoLeft() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Dana', 'Sam', 'Pat', 'Robin' }) KvellTestAccess.person(first, ADMIN, null);
            KvellTestMove.runner('Riley', ADMIN);
        }
        KvellTestLocations.add('Maple Example', KvellTestAccess.ZONE);
        for (String name : new List<String>{ 'Birch Example', 'Cedar Example' }) KvellTestLocations.forPeopleChosen(name, KvellTestAccess.ZONE);
        KvellTestMove.meet();
        KvellMoveFacts.knownInTest.remove(KvellTestMove.people.get('Riley').Id); // Salesforce shows whoever runs the account every location
        KvellTestMove.own('Pat', 'Cedar');
        KvellTestMove.choose('Robin', 'Maple');
        account('update', new User(Id = KvellTestMove.people.get('Pat').Id, IsActive = false));
        PermissionSetAssignment given = [SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :KvellTestMove.people.get('Robin').Id AND PermissionSet.Name = 'Kvell_Admin'];
        account('delete', given);
        KvellTestMove.openAndLook();
        Test.startTest(); // its own count of queries
        Map<String, Object> page = KvellTestMove.page();
        Set<String> notOver = new Set<String>();
        for (Object raw : (List<Object>) page.get('notOver')) {
            Map<String, Object> one = (Map<String, Object>) raw;
            for (Object location : (List<Object>) one.get('Locations')) notOver.add(KvellTestMove.first(one.get('User')) + ' ' + one.get('Why') + ' ' + KvellTestMove.place(location));
        }
        Assert.areEqual(new Set<String>{ 'Pat off Cedar', 'Robin off Maple' }, notOver, 'both are named, with what names them');
        Assert.areEqual(new Set<Object>{ (String) KvellTestMove.places.get('Birch'), (String) KvellTestMove.places.get('Cedar') }, new Set<Object>((List<Object>) page.get('nobody')), 'and what nobody opens');
        KvellTestMove.move(new Map<String, Object>{ 'Supers' => KvellTestMove.each(new List<String>{ 'Dana', 'Sam' }), 'Name' => 'Example Center' });
        Assert.areEqual(new Set<String>{ 'Maple Dana inCharge = inCharge', 'Maple Sam inCharge = inCharge' }, KvellTestMove.checked(KvellTestMove.page()), 'the move goes through');
        Assert.isNull(userOf('Pat'), 'without them');
        Test.stopTest();
    }

    // Copy 6: two people of one name, with an email each, are asked about, and kept as two.
    @IsTest
    static void twoPeopleOfOneName() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Bo', 'Casey' }) KvellTestAccess.person(first, BOTH, null);
            KvellTestMove.runner('Riley', ADMIN);
        }
        KvellTestLocations.add('Maple Example', KvellTestAccess.ZONE);
        KvellTestMove.meet();
        account('update', new User(Id = KvellTestMove.people.get('Casey').Id, FirstName = 'BO')); // still Casey to this test
        KvellTestMove.openAndLook();
        Test.startTest(); // its own count of queries
        Map<String, Object> answers = new Map<String, Object>{ 'Keep' => KvellTestMove.each(new List<String>{ '-Riley' }), 'Supers' => KvellTestMove.each(new List<String>{ 'Bo', 'Casey' }) };
        KvellTestMove.answer(answers);
        Set<String> asked = KvellTestMove.asked(KvellTestMove.page());
        Assert.isTrue(asked.size() == 1 && (asked.contains('same Bo Casey') || asked.contains('same Casey Bo')), 'are they one person: ' + asked);
        answers.put('Same', new List<Object>{ new Map<String, Object>{ 'Users' => new List<Object>{ KvellTestMove.idOf('Bo'), KvellTestMove.idOf('Casey') }, 'Yes' => false } });
        KvellTestMove.move(answers);
        Assert.areNotEqual(userOf('Bo').get('Person'), userOf('Casey').get('Person'), 'kept as two people');
        Assert.isTrue(userOf('Bo').get('Super') == true && userOf('Casey').get('Super') == true, 'and two super admins');
        Test.stopTest();
    }

    // Copies 5 and 6: two sign-ins with one email are asked about. One person is one super admin, by a tick; two people are two.
    @IsTest
    static void twoSignInsWithOneEmail() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Bo', 'Casey' }) KvellTestAccess.person(first, BOTH, null, 'kvell.casey@example.invalid');
            KvellTestMove.runner('Riley', ADMIN);
        }
        KvellTestLocations.add('Maple Example', KvellTestAccess.ZONE);
        KvellTestMove.meet();
        KvellTestMove.openAndLook();
        Test.startTest(); // its own count of queries
        Map<String, Object> answers = new Map<String, Object>{ 'Keep' => KvellTestMove.each(new List<String>{ '-Riley' }), 'Supers' => KvellTestMove.each(new List<String>{ 'Bo', 'Casey' }) };
        KvellTestMove.answer(answers);
        Set<String> asked = KvellTestMove.asked(KvellTestMove.page());
        Assert.isTrue(asked.contains('same Bo Casey') || asked.contains('same Casey Bo'), 'are they one person: ' + asked);
        List<Object> two = new List<Object>{ KvellTestMove.idOf('Bo'), KvellTestMove.idOf('Casey') };
        answers.put('Same', new List<Object>{ new Map<String, Object>{ 'Users' => two, 'Yes' => false } });
        KvellTestMove.answer(answers);
        Assert.areEqual(new Set<String>(), KvellTestMove.asked(KvellTestMove.page()), 'two people are two super admins');
        answers.put('Same', new List<Object>{ new Map<String, Object>{ 'Users' => two, 'Yes' => true } });
        KvellTestMove.answer(answers);
        Assert.areEqual(new Set<String>{ 'one' }, KvellTestMove.asked(KvellTestMove.page()), 'one person is one');
        answers.put('One', true);
        KvellTestMove.move(answers);
        Assert.areEqual(userOf('Bo').get('Person'), userOf('Casey').get('Person'), 'kept as one person');
        Test.stopTest();
    }

    // Copy 7: opened by a role above, by a share by hand, and to look at only. Each must be answered, and what the tidying will delete is listed.
    @IsTest
    static void openedBySalesforcesOwnSettings() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            UserRole above = new UserRole(Name = 'Kvell example above', DeveloperName = 'Kvell_Example_Above');
            insert above;
            UserRole below = new UserRole(Name = 'Kvell example below', DeveloperName = 'Kvell_Example_Below', ParentRoleId = above.Id);
            insert below;
            KvellTestAccess.person('Dana', ADMIN, below.Id);
            KvellTestAccess.person('Casey', ADMIN, above.Id);
            for (String first : new List<String>{ 'Sam', 'Robin' }) KvellTestAccess.person(first, ADMIN, null);
            KvellTestMove.runner('Riley', ADMIN);
        }
        for (String name : new List<String>{ 'Maple Example', 'Cedar Example' }) KvellTestLocations.forPeopleChosen(name, KvellTestAccess.ZONE);
        update new Kvell_Center__c(Id = KvellTestAccess.locations().get('Maple'), Only_People_Chosen__c = true); // the first is every admin's otherwise
        KvellTestMove.meet();
        KvellTestMove.own('Dana', 'Cedar');
        byHand('Sam', 'Cedar', 'Edit');
        byHand('Robin', 'Cedar', 'Read');
        KvellTestMove.openAndLook();
        Test.startTest(); // its own count of queries
        Map<String, Object> page = KvellTestMove.page();
        assertHas(KvellTestMove.opens(page), new List<String>{ 'Cedar Dana owns > inCharge', 'Cedar Casey salesforce > null', 'Cedar Sam salesforce > null', 'Cedar Robin look > null' });
        assertHas(KvellTestMove.asked(page), new List<String>{ 'place Casey Cedar', 'place Sam Cedar', 'place Robin Cedar', 'keep Riley' });
        Set<Object> named = new Set<Object>();
        for (Object share : (List<Object>) page.get('shares')) named.add(((Map<String, Object>) share).get('To'));
        Assert.areEqual(new Set<Object>{ 'Sam Example', 'Robin Example' }, named, 'the shares by hand, by whom they name');
        KvellTestMove.move(new Map<String, Object>{
            'Keep' => KvellTestMove.each(new List<String>{ '-Riley' }), 'Places' => placed(new Map<String, String>{ 'Casey Cedar' => 'leaveOut', 'Sam Cedar' => 'letIn', 'Robin Cedar' => 'letIn' }),
            'Supers' => KvellTestMove.each(new List<String>{ 'Dana', 'Sam' }), 'Name' => 'Example Center'
        });
        Assert.areEqual(new Set<String>{ 'Cedar Dana inCharge = inCharge', 'Cedar Sam letIn = letIn', 'Cedar Robin letIn = letIn' }, KvellTestMove.checked(KvellTestMove.page()), 'as answered');
        Test.stopTest();
    }

    // Copy 8: the mail account and the builder hold the old permission. Neither becomes a super admin unasked; with both left out, a real admin can be named.
    @IsTest
    static void theMailAccountAndTheBuilder() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Dana', 'Sam' }) KvellTestAccess.person(first, ADMIN, null);
            KvellTestAccess.person('Mailbox', BOTH, null);
            KvellTestMove.runner('Riley', BOTH);
        }
        KvellTestLocations.add('Maple Example', KvellTestAccess.ZONE);
        KvellTestMove.meet();
        KvellMoveFacts.mailInTest = KvellTestMove.people.get('Mailbox').Id;
        KvellTestMove.openAndLook();
        Test.startTest(); // its own count of queries
        assertHas(KvellTestMove.asked(KvellTestMove.page()), new List<String>{ 'keep Mailbox', 'keep Riley' });
        KvellTestMove.move(new Map<String, Object>{ 'Keep' => KvellTestMove.each(new List<String>{ '-Mailbox', '-Riley' }), 'Supers' => KvellTestMove.each(new List<String>{ 'Dana', 'Sam' }) });
        Assert.isNull(userOf('Mailbox'), 'the mail account is brought over nowhere');
        Assert.isTrue(userOf('Dana').get('Super') == true && userOf('Sam').get('Super') == true, 'two real admins run access');
        Test.stopTest();
    }

    // Copy 8 too: both kept, and neither confirmed as a super admin. They keep what they open for another reason, and a real admin can still be named.
    @IsTest
    static void theMailAccountAndTheBuilderKeptAndUnticked() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Dana', 'Sam' }) KvellTestAccess.person(first, ADMIN, null);
            KvellTestAccess.person('Mailbox', BOTH, null);
            KvellTestMove.runner('Riley', BOTH);
        }
        KvellTestLocations.add('Maple Example', KvellTestAccess.ZONE);
        KvellTestMove.meet();
        KvellMoveFacts.mailInTest = KvellTestMove.people.get('Mailbox').Id;
        KvellTestMove.openAndLook();
        Test.startTest(); // its own count of queries
        Map<String, Object> answers = new Map<String, Object>{ 'Keep' => KvellTestMove.each(new List<String>{ 'Mailbox', 'Riley' }) };
        KvellTestMove.answer(answers);
        Assert.areEqual(new Set<String>{ 'super Mailbox', 'super Riley' }, KvellTestMove.asked(KvellTestMove.page()), 'neither is one unasked');
        answers.put('Supers', KvellTestMove.each(new List<String>{ '-Mailbox', '-Riley', 'Dana', 'Sam' }));
        KvellTestMove.move(answers);
        Assert.areEqual(new Set<String>{
            'Maple Dana inCharge = inCharge', 'Maple Sam inCharge = inCharge', 'Maple Mailbox inCharge = inCharge', 'Maple Riley inCharge = inCharge'
        }, KvellTestMove.checked(KvellTestMove.page()), 'all four open what every admin does');
        for (String first : new List<String>{ 'Mailbox', 'Riley' }) Assert.areEqual(false, userOf(first).get('Super'), first + ' is no super admin');
        Assert.isTrue(userOf('Dana').get('Super') == true && userOf('Sam').get('Super') == true, 'the two named are');
        Test.stopTest();
    }

    // Copy 11: people with a copied permission set, whom only leaving out will do for, and a location shared by hand with a group, which is listed.
    @IsTest
    static void aCopiedPermissionSetAndAGroup() {
        Group club = new Group(Name = 'Kvell example club', DeveloperName = 'Kvell_Example_Club', Type = 'Regular');
        System.runAs(new User(Id = UserInfo.getUserId())) {
            PermissionSet copied = new PermissionSet(Name = 'Kvell_Example_Copy', Label = 'Kvell Example Copy');
            insert copied;
            insert new ObjectPermissions(
                ParentId = copied.Id, SobjectType = 'Kvell_Center__c', PermissionsRead = true, PermissionsCreate = false, PermissionsEdit = false,
                PermissionsDelete = false, PermissionsViewAllRecords = false, PermissionsModifyAllRecords = false
            );
            for (String first : new List<String>{ 'Pat', 'Robin', 'Bo' }) KvellTestAccess.person(first, new List<String>{ 'Kvell_Example_Copy' }, null);
            for (String first : new List<String>{ 'Dana', 'Sam' }) KvellTestAccess.person(first, BOTH, null);
            KvellTestMove.runner('Riley', ADMIN);
            insert club;
        }
        KvellTestLocations.add('Maple Example', KvellTestAccess.ZONE);
        KvellTestMove.meet();
        insert new Kvell_Center__Share(ParentId = KvellTestMove.places.get('Maple'), UserOrGroupId = club.Id, RowCause = 'Manual', AccessLevel = 'Read');
        for (String first : new List<String>{ 'Pat', 'Robin', 'Bo' }) byHand(first, 'Maple', 'Read');
        KvellTestMove.openAndLook();
        Test.startTest(); // its own count of queries
        Map<String, Object> page = KvellTestMove.page();
        assertHas(KvellTestMove.asked(page), new List<String>{ 'keep Pat', 'keep Robin', 'keep Bo' });
        for (Object raw : (List<Object>) page.get('people')) {
            Map<String, Object> person = (Map<String, Object>) raw;
            if (person.get('Id') == KvellTestMove.idOf('Pat')) Assert.areEqual(new List<Object>{ 'Kvell Example Copy' }, person.get('Through'), 'by what');
        }
        Set<Object> named = new Set<Object>();
        for (Object share : (List<Object>) page.get('shares')) named.add(((Map<String, Object>) share).get('To'));
        Assert.isTrue(named.contains('Kvell example club'), 'the group is named: ' + named);
        Map<String, Object> answers = new Map<String, Object>{ 'Keep' => KvellTestMove.each(new List<String>{ '-Riley', 'Pat', '-Robin', '-Bo' }), 'Supers' => KvellTestMove.each(new List<String>{ 'Dana', 'Sam' }) };
        KvellTestMove.answer(answers);
        Assert.areEqual(new Set<String>{ 'keep Pat' }, KvellTestMove.asked(KvellTestMove.page()), 'keeping one is no answer while they lack Kvell Admin');
        answers.put('Keep', KvellTestMove.each(new List<String>{ '-Riley', '-Pat', '-Robin', '-Bo' }));
        KvellTestMove.move(answers);
        Assert.isNull(userOf('Pat'), 'none of them is brought over');
        Test.stopTest();
    }

    // Copy 10: 60 departments and 300 admins, five of them chosen for each. The text of it reads back as it was, fits where it is kept, and is small enough for a page.
    @IsTest
    static void sixtyDepartmentsAndThreeHundredAdmins() {
        List<Object> locations = new List<Object>();
        for (Integer i = 0; i < 60; i++) locations.add(new List<Object>{ 'location' + String.valueOf(1000 + i), 'Example ' + i, KvellTestAccess.ZONE });
        List<Object> everyone = new List<Object>();
        List<Object> opens = new List<Object>();
        for (Integer i = 0; i < 300; i++) {
            Boolean isOld = i < 2;
            everyone.add(new List<Object>{ 'person' + String.valueOf(1000 + i), 'Person ' + i + ' Example', 'person' + i + '@example.invalid', 'yes', new List<Object>(), isOld, false, false });
            List<String> line = new List<String>();
            for (Integer j = 0; j < 60; j++) line.add(isOld ? '1' : Math.mod(i, 60) == j ? '8' : '-');
            opens.add(String.join(line, ''));
        }
        String text = JSON.serialize(new List<Object>{ locations, everyone, opens, new List<Object>(), new List<Object>() });
        Assert.isTrue(text.length() < 4 * 131072, text.length() + ' characters');
        Test.startTest(); // its own count of time
        Assert.isTrue(KvellMoveFacts.isSmallEnough(text, 'person1000'), 'a page can work it out');
        System.debug(LoggingLevel.INFO, '60 departments and 300 admins: ' + text.length() + ' characters, heap ' + Limits.getHeapSize() + ', CPU ' + Limits.getCpuTime());
        Test.stopTest();
    }
}
