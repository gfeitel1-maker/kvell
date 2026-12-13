/**
 * Tests for removing an age group through Kvell's door (D114, ROOMS-47): its room links go with it,
 * the special programs naming it are cleared, all in one change kept in the history, and Undo brings
 * everything back. Every record here is invented. They run in Kvell's org (salesforce/skills/deploy-to-org).
 * The comment above each test names the protocol statements it proves.
 */
@IsTest
private class KvellAgeGroupRemovalTest {
    /** An admin (with Kvell's permission set unless firstName is null), saved in a runAs of its own (no mixed save). */
    private static User admin(String firstName) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvag', Email = 'kvell.agegroups@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = firstName,
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.agegroups.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            if (firstName != null) {
                PermissionSet kvell = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'];
                insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = kvell.Id);
            }
        }
        return u;
    }

    /**
     * Pre-K is used by two rooms and one special program; Toddlers by one room (Pre-K 2 has both).
     * Made by the user running the test, so an admin removing one removes another's age group.
     */
    @TestSetup
    static void makeCenter() {
        insert new Kvell_Center__c(
            Name = 'Test Center (synthetic)', Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0),
            Open_Weekdays__c = 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c = 'America/New_York'
        );
        Kvell_Age_Group__c preK = new Kvell_Age_Group__c(Center__c = KvellTestLocations.here(), Name = 'Pre-K', Children_Per_Teacher__c = 10, Nap_Children_Per_Teacher__c = 20);
        Kvell_Age_Group__c toddlers = new Kvell_Age_Group__c(Center__c = KvellTestLocations.here(), Name = 'Toddlers', Children_Per_Teacher__c = 4);
        insert new List<Kvell_Age_Group__c>{ preK, toddlers };
        Kvell_Room__c one = new Kvell_Room__c(Center__c = KvellTestLocations.here(), Name = 'Pre-K 1', Active__c = true, Child_Count__c = 16);
        Kvell_Room__c two = new Kvell_Room__c(Center__c = KvellTestLocations.here(), Name = 'Pre-K 2', Active__c = true, Child_Count__c = 14);
        Kvell_Room__c tod = new Kvell_Room__c(Center__c = KvellTestLocations.here(), Name = 'Toddlers 1', Active__c = true, Child_Count__c = 8);
        insert new List<Kvell_Room__c>{ one, two, tod };
        insert new List<Kvell_Room_Age_Group__c>{
            new Kvell_Room_Age_Group__c(Room__c = one.Id, Age_Group__c = preK.Id, Unique_Key__c = one.Id + ':' + preK.Id),
            new Kvell_Room_Age_Group__c(Room__c = two.Id, Age_Group__c = preK.Id, Unique_Key__c = two.Id + ':' + preK.Id),
            new Kvell_Room_Age_Group__c(Room__c = two.Id, Age_Group__c = toddlers.Id, Unique_Key__c = two.Id + ':' + toddlers.Id),
            new Kvell_Room_Age_Group__c(Room__c = tod.Id, Age_Group__c = toddlers.Id, Unique_Key__c = tod.Id + ':' + toddlers.Id)
        };
        insert new List<Kvell_Program__c>{
            new Kvell_Program__c(Center__c = KvellTestLocations.here(),
                Name = 'Family Gym', Active__c = true, Place__c = 'Gym', Age_Group__c = preK.Id, Child_Count__c = 6,
                Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0)
            ),
            new Kvell_Program__c(Center__c = KvellTestLocations.here(),
                Name = 'Story Hour', Active__c = true, Place__c = 'Library', Staff_Needed__c = 1,
                Start_Time__c = Time.newInstance(10, 0, 0, 0), End_Time__c = Time.newInstance(11, 0, 0, 0)
            )
        };
    }

    private static Kvell_Age_Group__c ageGroup(String name) {
        return [SELECT Id, Name, Children_Per_Teacher__c, Nap_Children_Per_Teacher__c FROM Kvell_Age_Group__c WHERE Name = :name];
    }

    private static Kvell_Room__c room(String name) {
        return [SELECT Id FROM Kvell_Room__c WHERE Name = :name];
    }

    private static Kvell_Program__c program(String name) {
        return [SELECT Id, Age_Group__c, Child_Count__c, Staff_Needed__c FROM Kvell_Program__c WHERE Name = :name];
    }

    private static String fresh() {
        return JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '');
    }

    private static String seenNow() {
        return JSON.serialize(Datetime.now()).replace('"', '');
    }

    /** Salesforce keeps when a record changed to the second: wait for the next one before a change made "since". */
    private static void nextSecond() {
        Long second = Datetime.now().getTime() / 1000;
        while (Datetime.now().getTime() / 1000 == second) {
            continue;
        }
    }

    private static Map<String, Object> send(Map<String, Object> change) {
        return KvellController.applyChange(JSON.serialize(change));
    }

    /** The removal the Rooms screen sends (ROOMS-46), as kvellRecords' toDoorSteps makes it. */
    private static Map<String, Object> removal(Id ageGroupId, String seen) {
        return new Map<String, Object>{
            'label' => 'Removed Pre-K', 'area' => 'Rooms', 'action' => 'Removed', 'seen' => seen,
            'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Age_Group__c', 'id' => ageGroupId, 'name' => 'Pre-K' } }
        };
    }

    // ROOMS-47 ACCESS-3 ACCESS-9 HIST-8
    @IsTest
    static void removingAnAgeGroupTakesItsLinksAndClearsProgramsInOneEntryAndUndoBringsEverythingBack() {
        User dana = admin('Dana');
        Kvell_Age_Group__c preK = ageGroup('Pre-K');
        Map<String, Object> removed;
        System.runAs(dana) {
            removed = send(removal(preK.Id, fresh()));
        }
        Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Age_Group__c WHERE Name = 'Pre-K']);
        // Its two rooms' links are gone; Toddlers' links stay, so Pre-K 2 keeps Toddlers and Pre-K 1 has none.
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Room_Age_Group__c WHERE Room__c = :room('Pre-K 1').Id]);
        Assert.areEqual(ageGroup('Toddlers').Id, [SELECT Age_Group__c FROM Kvell_Room_Age_Group__c WHERE Room__c = :room('Pre-K 2').Id].Age_Group__c);
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Room_Age_Group__c]);
        // The program naming it is cleared, its children kept; the other program is untouched.
        Kvell_Program__c gym = program('Family Gym');
        Assert.isNull(gym.Age_Group__c);
        Assert.areEqual(6, gym.Child_Count__c);
        Assert.areEqual(1, program('Story Hour').Staff_Needed__c);
        // One entry holds it all: two links removed, the program changed, the age group removed.
        Kvell_Change__c entry = [SELECT Label__c, Area__c, Action__c, Records__c FROM Kvell_Change__c WHERE Id = :(Id) removed.get('entryId')];
        Assert.areEqual('Removed Pre-K', entry.Label__c);
        List<String> ops = new List<String>();
        for (Object raw : (List<Object>) JSON.deserializeUntyped(entry.Records__c)) {
            Map<String, Object> r = (Map<String, Object>) raw;
            ops.add(r.get('o') + ' ' + r.get('op'));
        }
        Assert.areEqual(new List<String>{
            'Kvell_Room_Age_Group__c delete', 'Kvell_Room_Age_Group__c delete', 'Kvell_Program__c update', 'Kvell_Age_Group__c delete'
        }, ops);

        Map<String, Object> undone;
        System.runAs(dana) {
            undone = send(new Map<String, Object>{ 'undo' => removed.get('entryId') });
        }
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Assert.areEqual('Undone: removed Pre-K.', undone.get('said'));
        Kvell_Age_Group__c back = ageGroup('Pre-K');
        Assert.areEqual(10, back.Children_Per_Teacher__c);
        Assert.areEqual(20, back.Nap_Children_Per_Teacher__c);
        for (String name : new List<String>{ 'Pre-K 1', 'Pre-K 2' }) {
            Id roomId = room(name).Id;
            Kvell_Room_Age_Group__c link = [SELECT Unique_Key__c FROM Kvell_Room_Age_Group__c WHERE Room__c = :roomId AND Age_Group__c = :back.Id];
            Assert.areEqual(roomId + ':' + back.Id, link.Unique_Key__c);
        }
        Assert.areEqual(4, [SELECT COUNT() FROM Kvell_Room_Age_Group__c]);
        Assert.areEqual(back.Id, program('Family Gym').Age_Group__c);
    }

    // ROOMS-47 HIST-3
    @IsTest
    static void aRemovalIsRefusedWithNothingSavedWhenALinkOrProgramChangedSince() {
        User dana = admin('Dana');
        User jordan = admin('Jordan');
        Kvell_Age_Group__c preK = ageGroup('Pre-K');
        Kvell_Program__c gym = program('Family Gym');
        // Dana reads a second after the setup's saves (the test's own person's): in their very second they
        // would count as since (HIST-3), and the removal would name them, not Jordan's change.
        nextSecond();
        String danaSaw = seenNow();
        nextSecond();
        System.runAs(jordan) {
            Map<String, Object> changed = send(new Map<String, Object>{
                'label' => 'Changed the special program Family Gym', 'area' => 'Setup', 'action' => 'Changed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{
                    'op' => 'update', 'o' => 'Kvell_Program__c', 'id' => gym.Id, 'name' => 'Family Gym', 'fields' => new Map<String, Object>{ 'Child_Count__c' => 7 }
                } }
            });
            Assert.areEqual(true, changed.get('ok'), String.valueOf(changed));
        }
        Map<String, Object> refused;
        System.runAs(dana) {
            refused = send(removal(preK.Id, danaSaw));
        }
        Assert.areEqual('changed', refused.get('kind'), String.valueOf(refused));
        String said = (String) refused.get('message');
        Assert.isTrue(said.startsWith('Jordan changed Family Gym '), said);
        Assert.isTrue(said.endsWith(' since you opened it. Nothing was saved.'), said);
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Age_Group__c WHERE Name = 'Pre-K']);
        Assert.areEqual(4, [SELECT COUNT() FROM Kvell_Room_Age_Group__c]);
        Assert.areEqual(preK.Id, program('Family Gym').Age_Group__c);

        // A room given the age group since is refused too, naming the room (read a second after Jordan's last save).
        nextSecond();
        String danaSawAgain = seenNow();
        nextSecond();
        Kvell_Room__c tod = room('Toddlers 1');
        System.runAs(jordan) {
            Map<String, Object> linked = send(new Map<String, Object>{
                'label' => 'Changed Toddlers 1', 'area' => 'Rooms', 'action' => 'Changed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{
                    'op' => 'links', 'kind' => 'roomAgeGroups', 'parent' => tod.Id, 'name' => 'Toddlers 1',
                    'wanted' => new List<Object>{ ageGroup('Toddlers').Id, preK.Id }
                } }
            });
            Assert.areEqual(true, linked.get('ok'), String.valueOf(linked));
        }
        System.runAs(dana) {
            refused = send(removal(preK.Id, danaSawAgain));
        }
        Assert.areEqual('changed', refused.get('kind'), String.valueOf(refused));
        Assert.isTrue(((String) refused.get('message')).startsWith('Jordan changed Toddlers 1 '), (String) refused.get('message'));
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Age_Group__c WHERE Name = 'Pre-K']);
        Assert.areEqual(5, [SELECT COUNT() FROM Kvell_Room_Age_Group__c]);
    }

    // ROOMS-47 ACCESS-5
    @IsTest
    static void someoneWithoutKvellAdminCanNotRemoveAnAgeGroup() {
        User outsider = admin(null);
        Kvell_Age_Group__c preK = ageGroup('Pre-K');
        Map<String, Object> refused;
        System.runAs(outsider) {
            refused = send(removal(preK.Id, fresh()));
        }
        Assert.areEqual('refused', refused.get('kind'));
        Assert.areEqual(KvellAnswers.NO_ACCESS, refused.get('message'));
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Age_Group__c WHERE Name = 'Pre-K']);
        Assert.areEqual(4, [SELECT COUNT() FROM Kvell_Room_Age_Group__c]);
        Assert.areEqual(preK.Id, program('Family Gym').Age_Group__c);
    }

    // ACCESS-3 ACCESS-5
    @IsTest
    static void aDeleteThePersonMayNotMakeIsThePlainNoAccessRefusalNeverASupportCode() {
        User dana = admin('Dana');
        Kvell_Room__c tod = room('Toddlers 1');
        Map<String, Object> refused;
        System.runAs(dana) {
            refused = send(new Map<String, Object>{
                'label' => 'Removed Toddlers 1', 'area' => 'Rooms', 'action' => 'Removed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Room__c', 'id' => tod.Id, 'name' => 'Toddlers 1' } }
            });
        }
        Assert.areEqual('refused', refused.get('kind'), String.valueOf(refused));
        Assert.areEqual(KvellAnswers.NO_ACCESS, refused.get('message'));
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Room__c WHERE Name = 'Toddlers 1']);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Support_Log__c]);
        // Salesforce's words for it, recognised; another type error is still a problem.
        Assert.isTrue(KvellAnswers.isAccess(new TypeException('DML operation DELETE not allowed on Kvell_Room__c')));
        Assert.isFalse(KvellAnswers.isAccess(new TypeException('Invalid conversion from runtime type String to Date')));
    }

    // DATA-37
    @IsTest
    static void salesforceRefusesAProgramNamingBothButKeepsOneNamingNeither() {
        Kvell_Program__c gym = program('Family Gym');
        gym.Staff_Needed__c = 2;
        Database.SaveResult both = Database.update(gym, false);
        Assert.isFalse(both.isSuccess());
        Assert.areEqual(
            'Enter a number of staff, or an age group and its number of children, not both.',
            both.getErrors()[0].getMessage()
        );
        Kvell_Program__c neither = new Kvell_Program__c(Id = gym.Id, Age_Group__c = null);
        Assert.isTrue(Database.update(neither, false).isSuccess());
        Assert.isNull(program('Family Gym').Age_Group__c);
    }
}
