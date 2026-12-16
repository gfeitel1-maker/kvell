/**
 * Tests for special programs (D106) on the server: the loader reads them and the days they are
 * placed on, the door saves a program, its days and covers for it (all or nothing, with history and
 * Undo), and the connector's read carries them. Every record here is invented. They run in Kvell's
 * org (salesforce/skills/deploy-to-org). The comment above each test names the protocol statements it proves.
 */
@IsTest
private class KvellProgramsTest {
    private static final Date SATURDAY = Date.newInstance(2026, 12, 12);

    /** An admin with only Kvell's permission set, saved in a runAs of its own (no mixed save). */
    private static User admin(String firstName) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvpg', Email = 'kvell.programs@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = firstName,
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.programs.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            PermissionSet kvell = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'];
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = kvell.Id);
        }
        return u;
    }

    @TestSetup
    static void makeCenter() {
        insert new Kvell_Center__c(
            Name = 'Test Center (synthetic)', Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0),
            Open_Weekdays__c = 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c = 'America/New_York'
        );
        insert new Kvell_Room__c(Center__c = KvellTestLocations.here(), Name = 'Pre-K 1', Active__c = true, Child_Count__c = 10);
        insert new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Avery Example', Role__c = 'Float', Active__c = true);
        Kvell_Program__c gym = new Kvell_Program__c(Center__c = KvellTestLocations.here(),
            Name = 'Saturday Family Gym', Active__c = true, Place__c = 'Gym', Staff_Needed__c = 2,
            Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0)
        );
        insert gym;
        insert new Kvell_Program_Day__c(Center__c = KvellTestLocations.here(), Program__c = gym.Id, Date__c = SATURDAY.addDays(-14), Repeat_Until__c = SATURDAY.addDays(7));
    }

    private static Kvell_Program__c gym() {
        return [SELECT Id, Name FROM Kvell_Program__c WHERE Name = 'Saturday Family Gym'];
    }

    private static String fresh() {
        return JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '');
    }

    private static Map<String, Object> send(Map<String, Object> change) {
        return KvellController.applyChange(JSON.serialize(change));
    }

    private static Map<String, Object> change(String label, List<Object> steps) {
        return new Map<String, Object>{ 'label' => label, 'area' => 'Setup', 'action' => 'Changed', 'seen' => fresh(), 'steps' => steps };
    }

    // DATA-29 DATA-5
    @IsTest
    static void theLoaderReadsEveryProgramAndEveryDayPlacedWhateverItsDate() {
        Kvell_Program__c club = new Kvell_Program__c(Center__c = KvellTestLocations.here(),
            Name = 'After-School Club', Active__c = false, Room__c = [SELECT Id FROM Kvell_Room__c].Id, Staff_Needed__c = 1,
            Start_Time__c = Time.newInstance(15, 30, 0, 0), End_Time__c = Time.newInstance(18, 0, 0, 0)
        );
        insert club;
        // One day long before the range: read too, so the Calendar shows the whole school year.
        Kvell_Program_Day__c earlier = new Kvell_Program_Day__c(Center__c = KvellTestLocations.here(), Program__c = club.Id, Date__c = SATURDAY.addDays(-60));
        insert earlier;
        Kvell_Program_Day__c later = new Kvell_Program_Day__c(Center__c = KvellTestLocations.here(), Program__c = club.Id, Date__c = SATURDAY.addDays(100), Start_Time__c = Time.newInstance(16, 0, 0, 0));
        insert later;
        Map<String, List<SObject>> records;
        System.runAs(admin('Dana')) {
            records = (Map<String, List<SObject>>) KvellController.loadCenter(SATURDAY, SATURDAY.addDays(6), null, null).get('records');
        }
        Assert.areEqual(2, records.get('programs').size());
        Set<Id> days = new Map<Id, SObject>(records.get('programDays')).keySet();
        Assert.areEqual(3, days.size(), 'the repeat, the day before the range and the day after it');
        Assert.isTrue(days.contains(earlier.Id));
        Assert.isTrue(days.contains(later.Id));
        Kvell_Program__c read = (Kvell_Program__c) records.get('programs')[0];
        Assert.areEqual('Gym', read.Place__c);
        Assert.areEqual(2, read.Staff_Needed__c);
    }

    // ACT-69 HIST-15 DATA-30
    @IsTest
    static void aProgramAndItsDaySaveTogetherThroughTheDoorWithHistoryAndUndoTakesBothBack() {
        Map<String, Object> made;
        Map<String, Object> undone;
        System.runAs(admin('Dana')) {
            made = send(change('Added a special program, Story Hour', new List<Object>{
                new Map<String, Object>{
                    'op' => 'create', 'o' => 'Kvell_Program__c', 'ref' => 'r0', 'name' => 'Story Hour',
                    'fields' => new Map<String, Object>{ 'Name' => 'Story Hour', 'Place__c' => 'Library', 'Staff_Needed__c' => 1, 'Start_Time__c' => '10:00:00.000Z', 'End_Time__c' => '11:00:00.000Z' }
                },
                new Map<String, Object>{
                    'op' => 'create', 'o' => 'Kvell_Program_Day__c', 'ref' => 'r1', 'name' => 'Story Hour on Saturday',
                    'fields' => new Map<String, Object>{ 'Program__c' => '@r0', 'Date__c' => '2026-12-12', 'Skipped_Dates__c' => null }
                }
            }));
            Assert.areEqual(true, made.get('ok'), String.valueOf(made));
            undone = send(new Map<String, Object>{ 'undo' => made.get('entryId') });
        }
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Assert.areEqual('Undone: added a special program, Story Hour.', undone.get('said'));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Program__c WHERE Name = 'Story Hour']);
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Program_Day__c]);
        Kvell_Change__c entry = [SELECT Area__c, Records__c FROM Kvell_Change__c WHERE Id = :(Id) made.get('entryId')];
        Assert.areEqual('Setup', entry.Area__c);
        Assert.areEqual(2, ((List<Object>) JSON.deserializeUntyped(entry.Records__c)).size());
    }

    // ACT-67 HIST-16 ACCESS-38
    @IsTest
    static void aCoverForAProgramSavesNamingItAndIsRefusedForBothOrNeitherAndWhenTheProgramChangedSince() {
        Kvell_Teacher__c avery = [SELECT Id FROM Kvell_Teacher__c];
        Kvell_Program__c gym = gym();
        Id roomId = [SELECT Id FROM Kvell_Room__c].Id;
        Map<String, Object> step = new Map<String, Object>{
            'op' => 'cover', 'teacherId' => avery.Id, 'programId' => gym.Id, 'date' => '2026-12-12', 'start' => '09:00', 'end' => '12:00'
        };
        Map<String, Object> saved;
        Map<String, Object> both;
        Map<String, Object> neither;
        System.runAs(admin('Dana')) {
            saved = send(change('Added a cover', new List<Object>{ step }));
            Map<String, Object> twice = step.clone();
            twice.put('roomId', roomId);
            both = send(change('Added a cover', new List<Object>{ twice }));
            Map<String, Object> none = step.clone();
            none.remove('programId');
            neither = send(change('Added a cover', new List<Object>{ none }));
        }
        Assert.areEqual(true, saved.get('ok'), String.valueOf(saved));
        Kvell_Cover__c cover = [SELECT Program__c, Room__c FROM Kvell_Cover__c];
        Assert.areEqual(gym.Id, cover.Program__c);
        Assert.isNull(cover.Room__c);
        Kvell_Change__c entry = [SELECT Records__c FROM Kvell_Change__c WHERE Id = :(Id) saved.get('entryId')];
        Map<String, Object> record = (Map<String, Object>) ((List<Object>) JSON.deserializeUntyped(entry.Records__c))[0];
        Assert.areEqual('Avery Example in Saturday Family Gym, 9:00 AM to 12:00 PM', record.get('name'));
        Assert.areEqual('Choose a room or a special program, not both.', both.get('message'));
        Assert.areEqual('Choose a room.', neither.get('message'));
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Cover__c]);
        // The program changed after the admin read it: refused, naming it (HIST-16).
        String saw = JSON.serialize(Datetime.now().addMinutes(-5)).replace('"', '');
        Map<String, Object> late;
        System.runAs(admin('Jordan')) {
            Map<String, Object> other = step.clone();
            other.put('start', '13:00');
            other.put('end', '14:00');
            late = send(new Map<String, Object>{ 'label' => 'Added a cover', 'area' => 'Covers', 'action' => 'Added', 'seen' => saw, 'steps' => new List<Object>{ other } });
        }
        Assert.areEqual('changed', late.get('kind'), String.valueOf(late));
        Assert.isTrue(((String) late.get('message')).contains('Saturday Family Gym'), String.valueOf(late));
    }

    // HIST-16
    @IsTest
    static void aCoverForAProgramIsRefusedWhenADayItIsPlacedOnWasChangedOrRemovedSinceTheAdminsRecordsWereRead() {
        Kvell_Teacher__c avery = [SELECT Id FROM Kvell_Teacher__c];
        Kvell_Program__c gym = gym();
        Kvell_Program_Day__c day = [SELECT Id FROM Kvell_Program_Day__c];
        Map<String, Object> step = new Map<String, Object>{
            'op' => 'cover', 'teacherId' => avery.Id, 'programId' => gym.Id, 'date' => '2026-12-12', 'start' => '09:00', 'end' => '10:00'
        };
        // Dana takes Saturday 19 off the repeat; her save is kept as made after Jordan read the records.
        Map<String, Object> taken;
        System.runAs(admin('Dana')) {
            taken = send(change('Took Saturday Family Gym off on Saturday, December 19 only', new List<Object>{
                new Map<String, Object>{
                    'op' => 'update', 'o' => 'Kvell_Program_Day__c', 'id' => day.Id, 'name' => 'Saturday Family Gym on Saturday',
                    'fields' => new Map<String, Object>{ 'Skipped_Dates__c' => '2026-12-19' }
                }
            }));
        }
        Assert.areEqual(true, taken.get('ok'), String.valueOf(taken));
        Test.setCreatedDate((Id) taken.get('entryId'), Datetime.now().addMinutes(2));
        Map<String, Object> afterChange;
        System.runAs(admin('Jordan')) {
            afterChange = send(change('Added a cover', new List<Object>{ step }));
        }
        Assert.areEqual('changed', afterChange.get('kind'), String.valueOf(afterChange));
        Assert.isTrue(((String) afterChange.get('message')).startsWith('Dana changed the days Saturday Family Gym is placed on '), String.valueOf(afterChange));
        Assert.isTrue(((String) afterChange.get('message')).endsWith(' since you opened it. Nothing was saved.'), String.valueOf(afterChange));

        // A day removed is seen by its history entry, since it can't be read any more.
        Map<String, Object> removed;
        System.runAs(admin('Dana')) {
            removed = send(change('Took Saturday Family Gym off on Saturday, December 12', new List<Object>{
                new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Program_Day__c', 'id' => day.Id, 'name' => 'Saturday Family Gym on Saturday' }
            }));
        }
        Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
        Test.setCreatedDate((Id) taken.get('entryId'), Datetime.now().addMinutes(-10));
        Test.setCreatedDate((Id) removed.get('entryId'), Datetime.now().addMinutes(2));
        Map<String, Object> afterRemoval;
        System.runAs(admin('Jordan')) {
            afterRemoval = send(change('Added a cover', new List<Object>{ step }));
        }
        Assert.areEqual('changed', afterRemoval.get('kind'), String.valueOf(afterRemoval));
        Assert.isTrue(((String) afterRemoval.get('message')).contains('changed the days Saturday Family Gym is placed on'), String.valueOf(afterRemoval));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c]);

        // Read after both changes, the cover saves.
        Test.setCreatedDate((Id) removed.get('entryId'), Datetime.now().addMinutes(-10));
        Map<String, Object> fresh;
        System.runAs(admin('Jordan')) {
            fresh = send(change('Added a cover', new List<Object>{ step }));
        }
        Assert.areEqual(true, fresh.get('ok'), String.valueOf(fresh));
    }

    // ACT-75
    @IsTest
    static void aPlacedDayRemovedWithItsCoversSavesAllOrNothingAndUndoBringsThemAllBack() {
        Kvell_Program__c gym = gym();
        Kvell_Program_Day__c day = [SELECT Id FROM Kvell_Program_Day__c];
        Kvell_Cover__c cover = new Kvell_Cover__c(
            Teacher__c = [SELECT Id FROM Kvell_Teacher__c].Id, Program__c = gym.Id, Date__c = SATURDAY,
            Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0)
        );
        insert cover;
        Map<String, Object> removed;
        Map<String, Object> back;
        System.runAs(admin('Dana')) {
            removed = send(change('Took Saturday Family Gym off on Saturday, November 28, and 1 more', new List<Object>{
                new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Program_Day__c', 'id' => day.Id, 'name' => 'Saturday Family Gym on Saturday' },
                new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Cover__c', 'id' => cover.Id, 'name' => 'Avery Example\'s cover in Saturday Family Gym' }
            }));
            Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
            Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Program_Day__c]);
            Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c]);
            back = send(new Map<String, Object>{ 'undo' => removed.get('entryId') });
        }
        Assert.areEqual(true, back.get('ok'), String.valueOf(back));
        Kvell_Program_Day__c remade = [SELECT Program__c, Repeat_Until__c FROM Kvell_Program_Day__c];
        Assert.areEqual(gym.Id, remade.Program__c);
        Assert.areEqual(SATURDAY.addDays(7), remade.Repeat_Until__c);
        Kvell_Cover__c again = [SELECT Program__c, Room__c, Date__c FROM Kvell_Cover__c];
        Assert.areEqual(gym.Id, again.Program__c);
        Assert.isNull(again.Room__c);
        Assert.areEqual(SATURDAY, again.Date__c);
    }

    private static Kvell_Cover__c gymCover(Date day) {
        return new Kvell_Cover__c(
            Teacher__c = [SELECT Id FROM Kvell_Teacher__c].Id, Program__c = gym().Id, Date__c = day,
            Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0)
        );
    }

    // ACT-75
    @IsTest
    static void aPlacedDayRemovedTakesItsCoversFoundInSalesforceLeavingADateAnotherDayRunsOnAndUndoBringsThemBack() {
        Kvell_Program_Day__c day = [SELECT Id FROM Kvell_Program_Day__c];
        // Another placed day runs on December 19 too, so that date's cover stays.
        insert new Kvell_Program_Day__c(Center__c = KvellTestLocations.here(), Program__c = gym().Id, Date__c = SATURDAY.addDays(7));
        insert new List<Kvell_Cover__c>{ gymCover(SATURDAY.addDays(-7)), gymCover(SATURDAY.addDays(7)), gymCover(SATURDAY.addDays(28)) };
        Map<String, Object> removed;
        Map<String, Object> back;
        System.runAs(admin('Dana')) {
            // Only the day is sent: the door finds its covers itself.
            removed = send(change('Removed Saturday Family Gym on every Saturday', new List<Object>{
                new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Program_Day__c', 'id' => day.Id, 'name' => 'Saturday Family Gym on Saturday' }
            }));
            Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
            List<Kvell_Cover__c> left = [SELECT Date__c FROM Kvell_Cover__c ORDER BY Date__c];
            Assert.areEqual(2, left.size());
            Assert.areEqual(SATURDAY.addDays(7), left[0].Date__c);
            Assert.areEqual(SATURDAY.addDays(28), left[1].Date__c); // never a date the day ran on
            back = send(new Map<String, Object>{ 'undo' => removed.get('entryId') });
        }
        Assert.areEqual(true, back.get('ok'), String.valueOf(back));
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Cover__c]);
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Program_Day__c]);
    }

    // ACT-75 ACT-79
    @IsTest
    static void aPlacedDayRemovedTakesAStandInsOtherCoversThatDayWithItsProgramPieceSoTheStandInIsNeverSplit() {
        Kvell_Program_Day__c day = [SELECT Id FROM Kvell_Program_Day__c];
        Kvell_Teacher__c ana = new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Ana Example', Role__c = 'Lead', Active__c = true);
        insert ana;
        insert new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = SATURDAY); // Ana is out that day (ACT-78)
        Id avery = [SELECT Id FROM Kvell_Teacher__c WHERE Name = 'Avery Example'].Id;
        Id preK = [SELECT Id FROM Kvell_Room__c].Id;
        // Avery in Ana's place on a Saturday: the gym in the morning, Pre-K 1 after; another day, a cover of their own in Pre-K 1.
        insert new List<Kvell_Cover__c>{
            new Kvell_Cover__c(Teacher__c = avery, Program__c = gym().Id, Date__c = SATURDAY, Stands_In_For__c = ana.Id,
                Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0)),
            new Kvell_Cover__c(Teacher__c = avery, Room__c = preK, Date__c = SATURDAY, Stands_In_For__c = ana.Id,
                Start_Time__c = Time.newInstance(13, 0, 0, 0), End_Time__c = Time.newInstance(15, 0, 0, 0)),
            new Kvell_Cover__c(Teacher__c = avery, Room__c = preK, Date__c = SATURDAY.addDays(-1),
                Start_Time__c = Time.newInstance(13, 0, 0, 0), End_Time__c = Time.newInstance(15, 0, 0, 0))
        };
        Map<String, Object> removed;
        Map<String, Object> back;
        System.runAs(admin('Dana')) {
            removed = send(change('Removed Saturday Family Gym on every Saturday', new List<Object>{
                new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Program_Day__c', 'id' => day.Id, 'name' => 'Saturday Family Gym on Saturday' }
            }));
            Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
            List<Kvell_Cover__c> left = [SELECT Date__c, Stands_In_For__c FROM Kvell_Cover__c];
            Assert.areEqual(1, left.size());
            Assert.areEqual(null, left[0].Stands_In_For__c);
            back = send(new Map<String, Object>{ 'undo' => removed.get('entryId') });
        }
        Assert.areEqual(true, back.get('ok'), String.valueOf(back));
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Cover__c WHERE Stands_In_For__c = :ana.Id]);
    }

    // ACT-75
    @IsTest
    static void aRepeatShortenedOrADateTakenOffTakesThoseDatesCoversOnly() {
        Kvell_Program_Day__c day = [SELECT Id FROM Kvell_Program_Day__c];
        insert new List<Kvell_Cover__c>{ gymCover(SATURDAY.addDays(-14)), gymCover(SATURDAY.addDays(-7)), gymCover(SATURDAY), gymCover(SATURDAY.addDays(7)) };
        Map<String, Object> shortened;
        System.runAs(admin('Dana')) {
            shortened = send(change('Changed Saturday Family Gym', new List<Object>{
                new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Program_Day__c', 'id' => day.Id, 'name' => 'Saturday Family Gym on Saturday',
                    'fields' => new Map<String, Object>{ 'Repeat_Until__c' => String.valueOf(SATURDAY.addDays(-7)).left(10), 'Skipped_Dates__c' => String.valueOf(SATURDAY.addDays(-14)).left(10) } }
            }));
        }
        Assert.areEqual(true, shortened.get('ok'), String.valueOf(shortened));
        List<Kvell_Cover__c> left = [SELECT Date__c FROM Kvell_Cover__c];
        Assert.areEqual(1, left.size());
        Assert.areEqual(SATURDAY.addDays(-7), left[0].Date__c);
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Program_Day__c WHERE Repeat_Until__c = :SATURDAY.addDays(-7)]);
    }

    @IsTest
    static void aPlacedDayRunsOnItsDateAndWeeklyUntilItsLastDateExceptTheDaysTakenOff() {
        Kvell_Program_Day__c d = new Kvell_Program_Day__c(Center__c = KvellTestLocations.here(), Date__c = SATURDAY, Repeat_Until__c = SATURDAY.addDays(14), Skipped_Dates__c = String.valueOf(SATURDAY.addDays(7)).left(10));
        Assert.isTrue(KvellDoor.runsOn(d, SATURDAY));
        Assert.isFalse(KvellDoor.runsOn(d, SATURDAY.addDays(7)));
        Assert.isTrue(KvellDoor.runsOn(d, SATURDAY.addDays(14)));
        Assert.isFalse(KvellDoor.runsOn(d, SATURDAY.addDays(21)));
        Assert.isFalse(KvellDoor.runsOn(d, SATURDAY.addDays(1)));
        Assert.isFalse(KvellDoor.runsOn(d, SATURDAY.addDays(-7)));
        Assert.isFalse(KvellDoor.runsOn(null, SATURDAY));
        // Days taken off read as kvellRecords reads them: commas, semicolons or spaces between.
        d.Skipped_Dates__c = String.valueOf(SATURDAY).left(10) + '; ' + String.valueOf(SATURDAY.addDays(14)).left(10);
        Assert.isFalse(KvellDoor.runsOn(d, SATURDAY));
        Assert.isTrue(KvellDoor.runsOn(d, SATURDAY.addDays(7)));
        Assert.isFalse(KvellDoor.runsOn(d, SATURDAY.addDays(14)));
    }

    // ACT-68 HIST-15
    @IsTest
    static void removingAProgramTakesItsDaysWithItUndoPutsThemBackAndAProgramACoverStaffsIsRefusedInWords() {
        Kvell_Program__c gym = gym();
        Map<String, Object> removal = change('Removed Saturday Family Gym', new List<Object>{
            new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Program__c', 'id' => gym.Id, 'name' => 'Saturday Family Gym' }
        });
        Map<String, Object> removed;
        Map<String, Object> back;
        System.runAs(admin('Dana')) {
            removed = send(removal);
            back = send(new Map<String, Object>{ 'undo' => removed.get('entryId') });
        }
        Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
        Assert.areEqual(true, back.get('ok'), String.valueOf(back));
        Kvell_Program__c remade = [SELECT Id FROM Kvell_Program__c WHERE Name = 'Saturday Family Gym'];
        Kvell_Program_Day__c day = [SELECT Program__c, Repeat_Until__c FROM Kvell_Program_Day__c];
        Assert.areEqual(remade.Id, day.Program__c);
        Assert.areEqual(SATURDAY.addDays(7), day.Repeat_Until__c);
        insert new Kvell_Cover__c(
            Teacher__c = [SELECT Id FROM Kvell_Teacher__c].Id, Program__c = remade.Id, Date__c = SATURDAY,
            Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(10, 0, 0, 0)
        );
        Map<String, Object> refused;
        System.runAs(admin('Jordan')) {
            refused = send(change('Removed Saturday Family Gym', new List<Object>{
                new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Program__c', 'id' => remade.Id, 'name' => 'Saturday Family Gym' }
            }));
        }
        Assert.areEqual('refused', refused.get('kind'));
        Assert.areEqual(
            'Saturday Family Gym still has covers. Remove them first, or make it inactive.',
            refused.get('message')
        );
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Program_Day__c]);
    }

    // ACCESS-37
    @IsTest
    static void anyAdminMayChangeAProgramAnotherAdminMade() {
        User dana = admin('Dana');
        User jordan = admin('Jordan');
        Map<String, Object> made;
        System.runAs(dana) {
            made = send(change('Added a special program, Story Hour', new List<Object>{
                new Map<String, Object>{
                    'op' => 'create', 'o' => 'Kvell_Program__c', 'ref' => 'r0', 'name' => 'Story Hour',
                    'fields' => new Map<String, Object>{ 'Name' => 'Story Hour', 'Place__c' => 'Library', 'Staff_Needed__c' => 1, 'Start_Time__c' => '10:00', 'End_Time__c' => '11:00' }
                }
            }));
        }
        Id storyId = (Id) ((Map<String, Object>) made.get('ids')).get('r0');
        Map<String, Object> changed;
        System.runAs(jordan) {
            changed = send(change('Changed Story Hour', new List<Object>{
                new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Program__c', 'id' => storyId, 'name' => 'Story Hour', 'fields' => new Map<String, Object>{ 'Active__c' => false } }
            }));
        }
        Assert.areEqual(true, changed.get('ok'), String.valueOf(changed));
        Assert.areEqual(false, [SELECT Active__c FROM Kvell_Program__c WHERE Id = :storyId].Active__c);
    }

    // API-20
    @IsTest
    static void theConnectorsReadOfTheCenterCarriesProgramsAndTheirDays() {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/kvell/v1/center';
        req.httpMethod = 'GET';
        req.params.put('from', '2026-12-12');
        req.params.put('to', '2026-12-18');
        Map<String, Object> answer;
        System.runAs(admin('Dana')) {
            answer = KvellApi.handleGet(req);
        }
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        Map<String, Object> records = (Map<String, Object>) JSON.deserializeUntyped(JSON.serialize(answer.get('records')));
        Assert.areEqual(1, ((List<Object>) records.get('programs')).size());
        Assert.areEqual(1, ((List<Object>) records.get('programDays')).size());
    }
}
