/**
 * Tests for Kvell's one door for changes (KvellDoor, through KvellController.applyChange), its
 * history and undo, the history reads, and a cover's plain refusals (ACT-7). Every record here is invented. They run in Kvell's org
 * (salesforce/skills/deploy-to-org). The comment above each test names the protocol statements it proves.
 */
@IsTest
private class KvellDoorTest {
    private static final Date MONDAY = Date.newInstance(2026, 12, 7);

    /** An admin with only Kvell's permission set (made before any Kvell record in the test; MIXED_DML). */
    private static User admin(String firstName) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvdr', Email = 'kvell.door@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = firstName,
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.door.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        // Users and permission sets are setup records: saved in a runAs of their own, so the test can
        // go on saving Kvell's records without Salesforce's mixed-save refusal.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            if (firstName != null) {
                PermissionSet kvell = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'];
                insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = kvell.Id);
            }
        }
        return u;
    }

    @TestSetup
    static void makeCenter() {
        insert new Kvell_Center__c(
            Name = 'Test Center', Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0),
            Open_Weekdays__c = 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c = 'America/New_York'
        );
        Kvell_Age_Group__c toddlers = new Kvell_Age_Group__c(Center__c = KvellTestLocations.here(), Name = 'Toddlers', Children_Per_Teacher__c = 4);
        Kvell_Age_Group__c infants = new Kvell_Age_Group__c(Center__c = KvellTestLocations.here(), Name = 'Infants', Children_Per_Teacher__c = 3);
        insert new List<Kvell_Age_Group__c>{ toddlers, infants };
        Kvell_Room__c room = new Kvell_Room__c(Center__c = KvellTestLocations.here(), Name = 'Toddlers 1', Active__c = true, Child_Count__c = 8);
        Kvell_Room__c other = new Kvell_Room__c(Center__c = KvellTestLocations.here(), Name = 'Infants 3', Active__c = true, Child_Count__c = 6);
        insert new List<Kvell_Room__c>{ room, other };
        insert new Kvell_Room_Age_Group__c(Room__c = room.Id, Age_Group__c = toddlers.Id, Unique_Key__c = room.Id + ':' + toddlers.Id);
        insert new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Ana Example', Role__c = 'Lead', Active__c = true),
            new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Avery Example', Role__c = 'Float', Active__c = true)
        };
        Kvell_Special_Day__c trip = new Kvell_Special_Day__c(Center__c = KvellTestLocations.here(), Name = 'Trip', Date__c = MONDAY, Closed__c = true);
        insert trip;
        insert new Kvell_Special_Day_Room__c(Special_Day__c = trip.Id, Room__c = room.Id, Unique_Key__c = trip.Id + ':' + room.Id);
    }

    private static Kvell_Room__c room(String name) {
        return [SELECT Id, Name, Child_Count__c FROM Kvell_Room__c WHERE Name = :name];
    }

    private static Kvell_Teacher__c teacher(String name) {
        return [SELECT Id, Name FROM Kvell_Teacher__c WHERE Name = :name];
    }

    /** A time after every record in the test was saved, so nothing reads as changed since. */
    private static String fresh() {
        return JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '');
    }

    /**
     * What an admin saw: now. Salesforce keeps when a record changed to the second, so a test then
     * waits for the next second (nextSecond) before the change made "since".
     */
    private static String seenNow() {
        return JSON.serialize(Datetime.now()).replace('"', '');
    }

    private static void nextSecond() {
        Long second = Datetime.now().getTime() / 1000;
        while (Datetime.now().getTime() / 1000 == second) {
            continue;
        }
    }

    private static Map<String, Object> send(Map<String, Object> change) {
        return KvellController.applyChange(JSON.serialize(change));
    }

    private static Map<String, Object> coverChange(Id teacherId, Id roomId, String seen) {
        return new Map<String, Object>{
            'label' => 'Added a cover', 'area' => 'Covers', 'action' => 'Added', 'group' => 'g1', 'seen' => seen,
            'steps' => new List<Object>{ new Map<String, Object>{
                'op' => 'cover', 'teacherId' => teacherId, 'roomId' => roomId, 'date' => '2026-12-07', 'start' => '10:45', 'end' => '11:15'
            } }
        };
    }

    private static Map<String, Object> roomChange(Id roomId, Integer count, String seen) {
        return new Map<String, Object>{
            'label' => 'Changed Toddlers 1', 'area' => 'Rooms', 'action' => 'Changed', 'seen' => seen,
            'steps' => new List<Object>{ new Map<String, Object>{
                'op' => 'update', 'o' => 'Kvell_Room__c', 'id' => roomId, 'name' => 'Toddlers 1', 'fields' => new Map<String, Object>{ 'Child_Count__c' => count }
            } }
        };
    }

    // HIST-1 HIST-6 ACT-50
    @IsTest
    static void aCoverGoesThroughTheDoorWithItsHistoryEntryInTheSameSave() {
        User ana = admin('Dana');
        Kvell_Teacher__c avery = teacher('Avery Example');
        Kvell_Room__c infants = room('Infants 3');
        Map<String, Object> result;
        System.runAs(ana) {
            result = send(coverChange(avery.Id, infants.Id, fresh()));
        }
        Assert.areEqual(true, result.get('ok'), String.valueOf(result));
        Kvell_Cover__c cover = [SELECT Id, Start_Time__c, End_Time__c, Date__c FROM Kvell_Cover__c];
        Assert.areEqual(cover.Id, ((Map<String, Object>) result.get('ids')).get('cover'));
        Kvell_Change__c entry = [SELECT Id, Label__c, Area__c, Action__c, Group__c, Records__c, CreatedById FROM Kvell_Change__c];
        Assert.areEqual(result.get('entryId'), entry.Id);
        Assert.areEqual('Added a cover', entry.Label__c);
        Assert.areEqual('Covers', entry.Area__c);
        Assert.areEqual('Added', entry.Action__c);
        Assert.areEqual('g1', entry.Group__c);
        Assert.areEqual(ana.Id, entry.CreatedById);
        List<Object> records = (List<Object>) JSON.deserializeUntyped(entry.Records__c);
        Map<String, Object> r = (Map<String, Object>) records[0];
        Assert.areEqual('create', r.get('op'));
        Assert.areEqual(cover.Id, r.get('id'));
        Assert.areEqual('10:45:00.000Z', ((Map<String, Object>) r.get('after')).get('Start_Time__c'));
    }

    // HIST-2 ACT-50
    @IsTest
    static void severalStepsSaveAllOrNothingUnderASavepoint() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Map<String, Object> result;
        System.runAs(dana) {
            result = send(new Map<String, Object>{
                'label' => 'Recorded an absence', 'area' => 'Absences', 'action' => 'Added', 'seen' => fresh(),
                'steps' => new List<Object>{
                    new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Absence__c', 'fields' => new Map<String, Object>{ 'Teacher__c' => ana.Id, 'Date__c' => '2026-12-07' } },
                    // The second refused by a validation rule (an end before its start): the first is taken back too.
                    new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Absence__c', 'fields' => new Map<String, Object>{
                        'Teacher__c' => ana.Id, 'Date__c' => '2026-12-08', 'Start_Time__c' => '11:00:00.000Z', 'End_Time__c' => '10:00:00.000Z'
                    } }
                }
            });
        }
        Assert.areEqual(false, result.get('ok'));
        Assert.areEqual('refused', result.get('kind'));
        Assert.isFalse(String.valueOf(result.get('message')).contains('FIELD_CUSTOM_VALIDATION'), 'the rule\'s own words, not Salesforce\'s wrapper');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Absence__c]);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c]);
    }

    // HIST-3
    @IsTest
    static void twoAdminsRacingTheSecondIsRefusedNamingWhoAndWhenWithNothingSaved() {
        User dana = admin('Dana');
        User jordan = admin('Jordan');
        Kvell_Room__c toddlers = room('Toddlers 1');
        String danaSaw = seenNow();
        nextSecond();
        System.runAs(jordan) {
            Assert.areEqual(true, send(roomChange(toddlers.Id, 10, fresh())).get('ok'));
        }
        Map<String, Object> result;
        System.runAs(dana) {
            result = send(roomChange(toddlers.Id, 12, danaSaw));
        }
        Assert.areEqual(false, result.get('ok'));
        Assert.areEqual('changed', result.get('kind'));
        String said = (String) result.get('message');
        Assert.isTrue(said.startsWith('Jordan changed Toddlers 1 '), said);
        Assert.isTrue(said.endsWith(' since you opened it. Nothing was saved.'), said);
        Assert.isTrue(said.contains(' AM') || said.contains(' PM'), said);
        Assert.areEqual(10, room('Toddlers 1').Child_Count__c);
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Change__c]);
    }

    // HIST-3: Salesforce keeps when a record was saved to the whole second, so another admin's save in
    // the same second as the read counts as after it; the admin's own save in that second doesn't. The
    // read is put in the very second of the save (its saved time), never left to the clock.
    @IsTest
    static void anotherAdminsSaveInTheSameSecondAsTheReadIsRefusedTheAdminsOwnIsNot() {
        User dana = admin('Dana');
        User jordan = admin('Jordan');
        Kvell_Room__c toddlers = room('Toddlers 1');
        System.runAs(jordan) {
            Assert.areEqual(true, send(roomChange(toddlers.Id, 10, fresh())).get('ok'));
        }
        Datetime jordanSaved = savedAt(toddlers.Id);
        Map<String, Object> result;
        Map<String, Object> mine;
        Datetime iSaved;
        System.runAs(dana) {
            result = send(roomChange(toddlers.Id, 12, asSeen(jordanSaved)));
            Assert.areEqual(true, send(roomChange(toddlers.Id, 12, fresh())).get('ok'));
            iSaved = savedAt(toddlers.Id);
            mine = send(roomChange(toddlers.Id, 14, asSeen(iSaved)));
        }
        Assert.areEqual('changed', result.get('kind'), String.valueOf(result));
        Assert.isTrue(String.valueOf(result.get('message')).startsWith('Jordan changed Toddlers 1 '), String.valueOf(result.get('message')));
        Assert.areEqual(0, Math.mod(iSaved.getTime(), 1000), 'Salesforce keeps whole seconds, so the read is in the second of the save');
        Assert.areEqual(true, mine.get('ok'), 'the admin\'s own save in the second they read: ' + mine);
        Assert.areEqual(14, room('Toddlers 1').Child_Count__c);
    }

    private static Datetime savedAt(Id recordId) {
        return [SELECT LastModifiedDate FROM Kvell_Room__c WHERE Id = :recordId].LastModifiedDate;
    }

    /** A read made in the very second `at`, half a second into it. */
    private static String asSeen(Datetime at) {
        return JSON.serialize(Datetime.newInstance(at.getTime() + 500)).replace('"', '');
    }

    // HIST-3
    @IsTest
    static void aRecordRemovedSinceIsRefusedAndOneNotChangedSinceSaves() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Absence__c gone = new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = MONDAY);
        insert gone;
        Id goneId = gone.Id;
        delete gone;
        Map<String, Object> removed;
        Map<String, Object> saved;
        System.runAs(dana) {
            removed = send(new Map<String, Object>{
                'label' => 'Removed an absence', 'area' => 'Absences', 'action' => 'Removed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Absence__c', 'id' => goneId, 'name' => 'Ana Example\'s absence' } }
            });
            saved = send(roomChange(room('Toddlers 1').Id, 9, fresh()));
        }
        Assert.areEqual('changed', removed.get('kind'));
        Assert.areEqual('Ana Example\'s absence was removed by someone else. Nothing was saved.', removed.get('message'));
        Assert.areEqual(true, saved.get('ok'));
        Assert.areEqual(9, room('Toddlers 1').Child_Count__c);
    }

    // HIST-4
    @IsTest
    static void aCoverIsRefusedWhenTheTeacherWasPlacedSinceNamingWhere() {
        User dana = admin('Dana');
        User jordan = admin('Jordan');
        Kvell_Teacher__c avery = teacher('Avery Example');
        nextSecond(); // the test's own records saved before the read, never in its second (HIST-3)
        String danaSaw = seenNow();
        nextSecond();
        System.runAs(jordan) {
            Assert.areEqual(true, send(coverChange(avery.Id, room('Toddlers 1').Id, fresh())).get('ok'));
        }
        Map<String, Object> result;
        System.runAs(dana) {
            result = send(coverChange(avery.Id, room('Infants 3').Id, danaSaw));
        }
        Assert.areEqual('changed', result.get('kind'));
        Assert.areEqual(
            'Avery Example is already covering Toddlers 1, 10:45 AM to 11:15 AM. Jordan added it at '
                + Datetime.now().format('h:mm a', 'America/New_York') + '. Nothing was saved.',
            result.get('message')
        );
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Cover__c]);
    }

    // HIST-4, R39: KvellDoor's cover check leaves out an absence with only one of its times because
    // Salesforce never saves one (Times_Both_Or_Neither); this holds it to that.
    @IsTest
    static void anAbsenceWithOnlyOneOfItsTimesIsNeverSaved() {
        Kvell_Teacher__c ana = teacher('Ana Example');
        List<Kvell_Absence__c> halves = new List<Kvell_Absence__c>{
            new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = MONDAY, Start_Time__c = Time.newInstance(9, 0, 0, 0)),
            new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = MONDAY, End_Time__c = Time.newInstance(10, 0, 0, 0))
        };
        for (Kvell_Absence__c half : halves) {
            try {
                insert half;
                Assert.fail('an absence with one time was saved');
            } catch (DmlException e) {
                Assert.areEqual('Enter both times for part of a day, or neither for the whole day.', e.getDmlMessage(0));
            }
        }
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Absence__c]);
    }

    // HIST-4
    @IsTest
    static void aCoverIsRefusedWhenTheRoomWasCoveredSinceOrTheTeacherRecordedOutOrMovedSince() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Teacher__c avery = teacher('Avery Example');
        Kvell_Room__c infants = room('Infants 3');
        Kvell_Room__c toddlers = room('Toddlers 1');
        nextSecond(); // the test's own records saved before the read, never in its second (HIST-3)
        String danaSaw = seenNow();
        nextSecond();
        // Another cover in the same room then, placed since.
        insert new Kvell_Cover__c(Teacher__c = ana.Id, Room__c = infants.Id, Date__c = MONDAY, Start_Time__c = Time.newInstance(10, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0));
        Map<String, Object> sameRoom;
        System.runAs(dana) {
            sameRoom = send(coverChange(avery.Id, infants.Id, danaSaw));
        }
        Assert.areEqual('changed', sameRoom.get('kind'));
        Assert.isTrue(((String) sameRoom.get('message')).startsWith('Ana Example is now in Infants 3, 10:00 AM to 12:00 PM. '), (String) sameRoom.get('message'));
        delete [SELECT Id FROM Kvell_Cover__c];
        // Recorded out then, since: never the reason (D25).
        insert new Kvell_Absence__c(Teacher__c = avery.Id, Date__c = MONDAY, Reason__c = 'Private reason');
        Map<String, Object> out;
        System.runAs(dana) {
            out = send(coverChange(avery.Id, toddlers.Id, danaSaw));
        }
        Assert.areEqual('changed', out.get('kind'));
        Assert.isTrue(((String) out.get('message')).startsWith('Avery Example is now absent at that time. '), (String) out.get('message'));
        Assert.isFalse(((String) out.get('message')).contains('Private reason'));
        delete [SELECT Id FROM Kvell_Absence__c];
        // A usual schedule changed since, placing them then.
        insert new Kvell_Usual_Block__c(Teacher__c = avery.Id, Kind__c = 'Room', Room__c = infants.Id, Weekday__c = 'Monday',
            Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0));
        Map<String, Object> moved;
        System.runAs(dana) {
            moved = send(coverChange(avery.Id, toddlers.Id, danaSaw));
        }
        Assert.areEqual('changed', moved.get('kind'));
        Assert.isTrue(((String) moved.get('message')).contains('Avery Example\'s usual schedule'), (String) moved.get('message'));
        Assert.isTrue(((String) moved.get('message')).contains('Avery Example is now in Infants 3 at that time.'), (String) moved.get('message'));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c]);
    }

    private static final Date TUESDAY = MONDAY.addDays(1);

    /** A stand-in's change: one cover step for each piece, each naming the teacher stood in for (R38). */
    private static Map<String, Object> standInChange(Id teacherId, Id standsInFor, Id roomId) {
        return standInChange(teacherId, standsInFor, roomId, new List<List<String>>{ new List<String>{ '09:00', '10:00' }, new List<String>{ '10:30', '12:00' } }, fresh());
    }

    private static Map<String, Object> standInChange(Object teacherId, Object standsInFor, Id roomId, List<List<String>> pieces, String seen) {
        List<Object> steps = new List<Object>();
        for (List<String> piece : pieces) {
            steps.add(new Map<String, Object>{
                'op' => 'cover', 'ref' => 'cover' + steps.size(), 'teacherId' => teacherId, 'roomId' => roomId, 'date' => String.valueOf(TUESDAY),
                'start' => piece[0], 'end' => piece[1], 'standsInFor' => standsInFor
            });
        }
        return new Map<String, Object>{ 'label' => 'Put Avery Example in for Ana Example on Tue, Dec 8', 'area' => 'Covers', 'action' => 'Added', 'seen' => seen, 'steps' => steps };
    }

    private static Kvell_Absence__c outAllDay(Id teacherId) {
        Kvell_Absence__c a = new Kvell_Absence__c(Teacher__c = teacherId, Date__c = TUESDAY);
        insert a;
        return a;
    }

    // ACT-76 R38 DATA-45
    @IsTest
    static void aStandInSavesAsOneChangeEachCoverNamingWhosePlaceItTakesAndUndoesAsOne() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Teacher__c avery = teacher('Avery Example');
        Kvell_Room__c infants = room('Infants 3');
        outAllDay(ana.Id);
        Map<String, Object> made;
        Map<String, Object> refused;
        Map<String, Object> undone;
        System.runAs(dana) {
            refused = send(standInChange(ana.Id, ana.Id, infants.Id));
            made = send(standInChange(avery.Id, ana.Id, infants.Id));
        }
        Assert.areEqual('Choose someone other than Ana Example to put in their place.', refused.get('message'), String.valueOf(refused));
        Assert.areEqual(true, made.get('ok'), String.valueOf(made));
        List<Kvell_Cover__c> covers = [SELECT Teacher__c, Stands_In_For__c FROM Kvell_Cover__c ORDER BY Start_Time__c];
        Assert.areEqual(2, covers.size());
        for (Kvell_Cover__c c : covers) {
            Assert.areEqual(avery.Id, c.Teacher__c);
            Assert.areEqual(ana.Id, c.Stands_In_For__c);
        }
        Kvell_Change__c entry = [SELECT Records__c FROM Kvell_Change__c WHERE Id = :(Id) made.get('entryId')];
        Map<String, Object> first = (Map<String, Object>) ((List<Object>) JSON.deserializeUntyped(entry.Records__c))[0];
        Assert.areEqual(String.valueOf(ana.Id), ((Map<String, Object>) first.get('after')).get('Stands_In_For__c'));
        System.runAs(dana) {
            undone = send(new Map<String, Object>{ 'undo' => made.get('entryId') });
        }
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c]);
    }

    // ACT-78 DATA-45
    @IsTest
    static void aStandInIsRefusedUnlessTheTeacherIsStillOutAllDayAsTheScreenReadIt() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Teacher__c avery = teacher('Avery Example');
        Kvell_Room__c infants = room('Infants 3');
        List<List<String>> morning = new List<List<String>>{ new List<String>{ '09:00', '12:00' } };
        Map<String, Object> notAnId;
        Map<String, Object> notOut;
        System.runAs(dana) {
            notAnId = send(standInChange(avery.Id, 'someone', infants.Id, morning, fresh()));
            notOut = send(standInChange(avery.Id, ana.Id, infants.Id, morning, fresh()));
        }
        Assert.areEqual('That teacher is no longer available.', notAnId.get('message'), String.valueOf(notAnId));
        Assert.areEqual('Ana Example isn\'t absent the whole day on Tue, Dec 8 any more, so nobody can be put in their place. Nothing was saved.', notOut.get('message'), String.valueOf(notOut));
        // Out for part of the day only.
        insert new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = TUESDAY, Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0));
        System.runAs(dana) {
            notOut = send(standInChange(avery.Id, ana.Id, infants.Id, morning, fresh()));
        }
        Assert.areEqual('refused', notOut.get('kind'), String.valueOf(notOut));
        delete [SELECT Id FROM Kvell_Absence__c];
        // Their absence recorded after the screen read the day.
        String danaSaw = seenNow();
        nextSecond();
        outAllDay(ana.Id);
        Map<String, Object> absenceSince;
        System.runAs(dana) {
            absenceSince = send(standInChange(avery.Id, ana.Id, infants.Id, morning, danaSaw));
        }
        Assert.areEqual('changed', absenceSince.get('kind'), String.valueOf(absenceSince));
        Assert.isTrue(((String) absenceSince.get('message')).contains('changed when Ana Example is absent on Tue, Dec 8'), (String) absenceSince.get('message'));
        Assert.isTrue(((String) absenceSince.get('message')).endsWith('Nobody was put in their place. Nothing was saved.'), (String) absenceSince.get('message'));
        // Their usual schedule for that day changed after the screen read it (read a second after the
        // absence was saved, which a read in that same second would count as since, HIST-3).
        nextSecond();
        String danaSawAgain = seenNow();
        nextSecond();
        insert new Kvell_Usual_Block__c(Teacher__c = ana.Id, Kind__c = 'Room', Room__c = infants.Id, Weekday__c = 'Tuesday',
            Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0));
        Map<String, Object> scheduleSince;
        System.runAs(dana) {
            scheduleSince = send(standInChange(avery.Id, ana.Id, infants.Id, morning, danaSawAgain));
        }
        Assert.areEqual('changed', scheduleSince.get('kind'), String.valueOf(scheduleSince));
        Assert.isTrue(((String) scheduleSince.get('message')).contains('changed Ana Example\'s usual schedule'), (String) scheduleSince.get('message'));
        // A block their day was worked out from, removed since: the screen sends the blocks it used.
        Kvell_Usual_Block__c used = [SELECT Id FROM Kvell_Usual_Block__c WHERE Teacher__c = :ana.Id];
        delete used;
        Map<String, Object> withBlocks = standInChange(avery.Id, ana.Id, infants.Id, morning, fresh());
        for (Object step : (List<Object>) withBlocks.get('steps')) ((Map<String, Object>) step).put('standInBlocks', new List<Object>{ String.valueOf(used.Id) });
        Map<String, Object> blockGone;
        System.runAs(dana) {
            blockGone = send(withBlocks);
        }
        Assert.areEqual('changed', blockGone.get('kind'), String.valueOf(blockGone));
        Assert.areEqual('Part of Ana Example\'s usual schedule for Tue, Dec 8 was removed or moved since you opened it. Nobody was put in their place. Nothing was saved.', blockGone.get('message'));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c]);
    }

    // ACT-78 ACT-76
    @IsTest
    static void aStandInForAFloatersWholeDayOfManyPiecesSavesWithinOneSave() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Teacher__c avery = teacher('Avery Example');
        Kvell_Room__c infants = room('Infants 3');
        outAllDay(ana.Id);
        // Fourteen pieces, 7:00 AM to 5:30 PM, each 30 minutes with 15 minutes between.
        List<List<String>> pieces = new List<List<String>>();
        for (Integer i = 0; i < 14; i++) {
            Time at = Time.newInstance(7, 0, 0, 0).addMinutes(45 * i);
            pieces.add(new List<String>{ String.valueOf(at).left(5), String.valueOf(at.addMinutes(30)).left(5) });
        }
        Map<String, Object> made;
        Integer before;
        Integer used;
        System.runAs(dana) {
            Test.startTest();
            before = Limits.getQueries();
            made = send(standInChange(avery.Id, ana.Id, infants.Id, pieces, fresh()));
            used = Limits.getQueries() - before;
            Test.stopTest();
        }
        Assert.areEqual(true, made.get('ok'), String.valueOf(made));
        Assert.areEqual(14, [SELECT COUNT() FROM Kvell_Cover__c WHERE Stands_In_For__c = :ana.Id]);
        Assert.isTrue(used < 50, 'queries for 14 pieces: ' + used);
    }

    // ACT-79 ACT-77
    @IsTest
    static void aStandInsCoversComeOffTogetherNeverOneByOne() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Teacher__c avery = teacher('Avery Example');
        Kvell_Room__c infants = room('Infants 3');
        outAllDay(ana.Id);
        Map<String, Object> made;
        System.runAs(dana) {
            made = send(standInChange(avery.Id, ana.Id, infants.Id));
        }
        Assert.areEqual(true, made.get('ok'), String.valueOf(made));
        List<Kvell_Cover__c> covers = [SELECT Id FROM Kvell_Cover__c ORDER BY Start_Time__c];
        Map<String, Object> one;
        Map<String, Object> both;
        System.runAs(dana) {
            one = send(new Map<String, Object>{ 'label' => 'Removed a cover', 'area' => 'Covers', 'action' => 'Removed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Cover__c', 'id' => covers[0].Id, 'name' => 'A cover' } } });
            both = send(new Map<String, Object>{ 'label' => 'Took Avery Example out of Ana Example\'s place on Tue, Dec 8', 'area' => 'Covers', 'action' => 'Removed', 'seen' => fresh(),
                'steps' => new List<Object>{
                    new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Cover__c', 'id' => covers[0].Id, 'name' => 'A cover' },
                    new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Cover__c', 'id' => covers[1].Id, 'name' => 'A cover' }
                } });
        }
        Assert.areEqual('Avery Example is in Ana Example\'s place on Tue, Dec 8, so their covers that day come off together. To take them out, choose "Take Avery Example out of Ana Example\'s place" in Coverage or in Avery Example\'s week. Nothing was saved.', one.get('message'), String.valueOf(one));
        Assert.areEqual(true, both.get('ok'), String.valueOf(both));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c]);
    }

    // ---------- a cover's plain refusals (ACT-7), through the door ----------

    /** What the door answers a cover step with, as the admin sees it: null when it saved. */
    private static String coverRefusal(User u, Id teacherId, Id roomId, String coverDate, String startTime, String endTime) {
        Map<String, Object> change = new Map<String, Object>{
            'label' => 'Added a cover', 'area' => 'Covers', 'action' => 'Added', 'seen' => fresh(),
            'steps' => new List<Object>{ new Map<String, Object>{
                'op' => 'cover', 'teacherId' => teacherId, 'roomId' => roomId, 'date' => coverDate, 'start' => startTime, 'end' => endTime
            } }
        };
        Map<String, Object> result;
        System.runAs(u) {
            result = KvellDoor.apply(JSON.serialize(change));
        }
        if (result.get('ok') == true) return null;
        Assert.areEqual('refused', result.get('kind'), String.valueOf(result));
        return (String) result.get('message');
    }

    // ACT-6 ACT-7
    @IsTest
    static void savesACoverChosenInAssignCover() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Room__c toddlers = room('Toddlers 1');
        Assert.isNull(coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-07', '09:00', '10:30'));
        Kvell_Cover__c saved = [SELECT Teacher__c, Room__c, Start_Time__c, End_Time__c, Date__c FROM Kvell_Cover__c];
        Assert.areEqual(ana.Id, saved.Teacher__c);
        Assert.areEqual(toddlers.Id, saved.Room__c);
        Assert.areEqual(Time.newInstance(9, 0, 0, 0), saved.Start_Time__c);
        Assert.areEqual(Time.newInstance(10, 30, 0, 0), saved.End_Time__c);
        Assert.areEqual(MONDAY, saved.Date__c);
        // The first and last times on the clock; and a time in Salesforce's own spelling is the same time.
        Assert.isNull(coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-08', '00:00', '23:55'));
        Assert.isNull(coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-09', '09:30:00.000Z', '10:00:00.000Z'));
        Date wednesday = MONDAY.addDays(2);
        Assert.areEqual(Time.newInstance(9, 30, 0, 0), [SELECT Start_Time__c FROM Kvell_Cover__c WHERE Date__c = :wednesday].Start_Time__c);
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Cover__c]);
    }

    // ACT-7
    @IsTest
    static void refusesATimeThatIsNotATimeInPlainWords() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Room__c toddlers = room('Toddlers 1');
        KvellIdNumbers.numberWaiting(); // as in a center at work: a refused change numbers nobody, so each would look again
        List<String> notTimes = new List<String>{ '9am', '9:00', '24:00', '25:00', '09:75', '09:60', '09:30:15.000Z' };
        for (String bad : notTimes) {
            Assert.areEqual('"' + bad + '" isn\'t a time. Use hours and minutes, like 09:30.',
                coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-07', bad, '10:30'), 'as a start: ' + bad);
        }
        Test.startTest(); // its own count of queries
        for (String bad : notTimes) {
            Assert.areEqual('"' + bad + '" isn\'t a time. Use hours and minutes, like 09:30.',
                coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-07', '08:00', bad), 'as an end: ' + bad);
        }
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c], 'refused covers are not saved');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c], 'nor kept in the history');
    }

    // ACT-7 HIST-4
    @IsTest
    static void refusesAMissingTeacherRoomDateOrTimeInPlainWords() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Room__c toddlers = room('Toddlers 1');
        Assert.areEqual('Choose a teacher.', coverRefusal(dana, null, toddlers.Id, '2026-12-07', '09:00', '10:00'));
        Assert.areEqual('Choose a room.', coverRefusal(dana, ana.Id, null, '2026-12-07', '09:00', '10:00'));
        Assert.areEqual('Choose a date.', coverRefusal(dana, ana.Id, toddlers.Id, null, '09:00', '10:00'));
        Assert.areEqual('Choose a start time.', coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-07', null, '10:00'));
        Assert.areEqual('Choose a start time.', coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-07', ' ', '10:00'));
        Assert.areEqual('Choose an end time.', coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-07', '09:00', null));
        Assert.areEqual('Choose an end time.', coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-07', '09:00', ''));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c], 'refused covers are not saved');
    }

    // ACT-7
    @IsTest
    static void refusesATeacherOrRoomNoLongerInKvellInPlainWords() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Room__c toddlers = room('Toddlers 1');
        Kvell_Teacher__c gone = new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Bea Example', Role__c = 'Assistant', Active__c = true);
        Kvell_Room__c goneRoom = new Kvell_Room__c(Center__c = KvellTestLocations.here(), Name = 'Toddlers 2', Active__c = true, Child_Count__c = 8);
        System.runAs(dana) {
            insert gone;
            insert goneRoom;
            // A test's own DML runs in system mode: Kvell Admin can't delete them, but they may go by other means.
            delete gone;
            delete goneRoom;
        }
        Assert.areEqual('That teacher is no longer available.', coverRefusal(dana, gone.Id, toddlers.Id, '2026-12-07', '09:00', '10:00'));
        Assert.areEqual('That room is no longer available.', coverRefusal(dana, ana.Id, goneRoom.Id, '2026-12-07', '09:00', '10:00'));
        Assert.areEqual('That teacher is no longer available.', coverRefusal(dana, toddlers.Id, toddlers.Id, '2026-12-07', '09:00', '10:00'),
            'a room\'s id is not a teacher');
        Assert.areEqual('That room is no longer available.', coverRefusal(dana, ana.Id, ana.Id, '2026-12-07', '09:00', '10:00'),
            'a teacher\'s id is not a room');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c], 'refused covers are not saved');
    }

    // ACT-7 R11
    @IsTest
    static void validationRulesRefuseInTheirOwnWords() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Room__c toddlers = room('Toddlers 1');
        Assert.areEqual('End Time must be after Start Time.', coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-07', '10:00', '09:00'));
        Assert.areEqual('End Time must be after Start Time.', coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-07', '10:00', '10:00'));
        Assert.areEqual('Times must be on 5-minute marks.', coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-07', '09:03', '10:00'));
        Assert.areEqual('Times must be on 5-minute marks.', coverRefusal(dana, ana.Id, toddlers.Id, '2026-12-07', '09:00', '10:59'));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c], 'refused covers are not saved');
    }

    // ACCESS-5 ACT-7
    @IsTest
    static void someoneWithoutKvellAdminCanNotSaveACoverAndIsToldWhy() {
        User outsider = admin(null);
        Assert.areEqual('You don\'t have access to Kvell. Ask your Salesforce administrator for the Kvell Admin permission set.',
            coverRefusal(outsider, teacher('Ana Example').Id, room('Toddlers 1').Id, '2026-12-07', '09:00', '10:00'));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c]);
    }

    // HIST-19 HIST-8
    @IsTest
    static void aCoverIsMadeOnlyAsACoverAndUndoStillBringsARemovedOneBack() {
        User dana = admin('Dana');
        Kvell_Teacher__c avery = teacher('Avery Example');
        Kvell_Room__c infants = room('Infants 3');
        String refusal = 'To change a cover, remove it and assign a new one. Nothing was saved.';
        Map<String, Object> made;
        Map<String, Object> placed;
        System.runAs(dana) {
            // A plain record step can't make a cover past its checks.
            made = send(new Map<String, Object>{
                'label' => 'Added a cover', 'area' => 'Covers', 'action' => 'Added', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Cover__c', 'fields' => new Map<String, Object>{
                    'Teacher__c' => avery.Id, 'Room__c' => infants.Id, 'Date__c' => '2026-12-07', 'Start_Time__c' => '10:45:00.000Z', 'End_Time__c' => '11:15:00.000Z'
                } } }
            });
            placed = send(coverChange(avery.Id, infants.Id, fresh()));
        }
        Assert.areEqual('refused', made.get('kind'));
        Assert.areEqual(refusal, made.get('message'));
        Assert.areEqual(true, placed.get('ok'), String.valueOf(placed));
        Kvell_Cover__c cover = [SELECT Id FROM Kvell_Cover__c];
        Map<String, Object> changed;
        Map<String, Object> removed;
        System.runAs(dana) {
            // Nor change one in place.
            changed = send(new Map<String, Object>{
                'label' => 'Changed a cover', 'area' => 'Covers', 'action' => 'Changed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Cover__c', 'id' => cover.Id, 'fields' => new Map<String, Object>{
                    'Start_Time__c' => '08:00:00.000Z'
                } } }
            });
            removed = send(new Map<String, Object>{
                'label' => 'Removed a cover', 'area' => 'Covers', 'action' => 'Removed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Cover__c', 'id' => cover.Id, 'name' => 'Avery Example in Infants 3' } }
            });
        }
        Assert.areEqual('refused', changed.get('kind'));
        Assert.areEqual(refusal, changed.get('message'));
        Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c]);
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Change__c], 'only the cover and its removal are in the history');
        // Undo of the removal still makes the cover again, with its times.
        Map<String, Object> undone;
        System.runAs(dana) {
            undone = send(new Map<String, Object>{ 'undo' => removed.get('entryId') });
        }
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Kvell_Cover__c back = [SELECT Teacher__c, Room__c, Start_Time__c, End_Time__c FROM Kvell_Cover__c];
        Assert.areEqual(avery.Id, back.Teacher__c);
        Assert.areEqual(infants.Id, back.Room__c);
        Assert.areEqual(Time.newInstance(10, 45, 0, 0), back.Start_Time__c);
        Assert.areEqual(Time.newInstance(11, 15, 0, 0), back.End_Time__c);
    }

    // HIST-8 HIST-9
    @IsTest
    static void undoTakesBackAMadeAChangedAndARemovedRecordAndSaysWhat() {
        User dana = admin('Dana');
        Kvell_Room__c toddlers = room('Toddlers 1');
        Kvell_Special_Day__c trip = [SELECT Id FROM Kvell_Special_Day__c];
        Map<String, Object> made;
        Map<String, Object> undone;
        System.runAs(dana) {
            made = send(coverChange(teacher('Avery Example').Id, room('Infants 3').Id, fresh()));
            undone = send(new Map<String, Object>{ 'undo' => made.get('entryId') });
        }
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Assert.areEqual('Undone: added a cover.', undone.get('said'));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Cover__c]);
        Kvell_Change__c undoEntry = [SELECT Label__c, Action__c, Undoes__c FROM Kvell_Change__c WHERE Id = :(Id) undone.get('entryId')];
        Assert.areEqual('Undid: added a cover', undoEntry.Label__c);
        Assert.areEqual('Undone', undoEntry.Action__c);
        Assert.areEqual(made.get('entryId'), undoEntry.Undoes__c);
        Map<String, Object> again;
        Map<String, Object> changed;
        Map<String, Object> removed;
        Map<String, Object> back;
        Map<String, Object> dayBack;
        System.runAs(dana) {
            again = send(new Map<String, Object>{ 'undo' => made.get('entryId') });
            changed = send(roomChange(toddlers.Id, 12, fresh()));
            back = send(new Map<String, Object>{ 'undo' => changed.get('entryId') });
            removed = send(new Map<String, Object>{
                'label' => 'Removed Trip', 'area' => 'Setup', 'action' => 'Removed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Special_Day__c', 'id' => trip.Id, 'name' => 'Trip' } }
            });
            dayBack = send(new Map<String, Object>{ 'undo' => removed.get('entryId') });
        }
        Assert.areEqual('That change was already undone.', again.get('message'));
        Assert.areEqual(true, back.get('ok'), String.valueOf(back));
        Assert.areEqual(8, room('Toddlers 1').Child_Count__c);
        Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
        Assert.areEqual(true, dayBack.get('ok'), String.valueOf(dayBack));
        // The day is made again with its room, so it never reads as the whole center closed.
        Kvell_Special_Day__c remade = [SELECT Id, Name, Closed__c, Date__c FROM Kvell_Special_Day__c];
        Assert.areEqual('Trip', remade.Name);
        Kvell_Special_Day_Room__c link = [SELECT Room__c, Unique_Key__c FROM Kvell_Special_Day_Room__c WHERE Special_Day__c = :remade.Id];
        Assert.areEqual(toddlers.Id, link.Room__c);
        Assert.areEqual(remade.Id + ':' + toddlers.Id, link.Unique_Key__c);
    }

    // SETUP-181
    @IsTest
    static void anItemMarkedDoneIsSavedOnTheCenterThroughTheDoorReadBackAndUndone() {
        User dana = admin('Dana');
        Id center = KvellTestLocations.here();
        Map<String, Object> marked;
        Map<String, Object> undone;
        Map<String, List<SObject>> loaded;
        System.runAs(dana) {
            marked = send(new Map<String, Object>{
                'label' => 'Marked Rooms done', 'area' => 'Setup', 'action' => 'Changed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{
                    'op' => 'update', 'o' => 'Kvell_Center__c', 'id' => center, 'name' => 'Test Center', 'fields' => new Map<String, Object>{ 'Setup_Done__c' => 'center;rooms' }
                } }
            });
            loaded = (Map<String, List<SObject>>) KvellController.loadCenter(MONDAY, MONDAY, null, null).get('records');
            undone = send(new Map<String, Object>{ 'undo' => marked.get('entryId') });
        }
        Assert.areEqual(true, marked.get('ok'), String.valueOf(marked));
        Assert.areEqual('center;rooms', loaded.get('centers')[0].get('Setup_Done__c'), 'the loader reads what was marked');
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Assert.isNull([SELECT Setup_Done__c FROM Kvell_Center__c WHERE Id = :center].Setup_Done__c, 'Undo puts it back on Today');
    }

    // MSG-61
    @IsTest
    static void draftingTurnedOffIsSavedOnTheCenterThroughTheDoorReadBackAndUndone() {
        User dana = admin('Dana');
        Id center = KvellTestLocations.here();
        Map<String, Object> off;
        Map<String, Object> undone;
        Map<String, List<SObject>> loaded;
        System.runAs(dana) {
            off = send(new Map<String, Object>{
                'label' => 'Turned off drafting messages', 'area' => 'Setup', 'action' => 'Changed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{
                    'op' => 'update', 'o' => 'Kvell_Center__c', 'id' => center, 'name' => 'Test Center', 'fields' => new Map<String, Object>{ 'Drafts_Off__c' => true }
                } }
            });
            loaded = (Map<String, List<SObject>>) KvellController.loadCenter(MONDAY, MONDAY, null, null).get('records');
            undone = send(new Map<String, Object>{ 'undo' => off.get('entryId') });
        }
        Assert.areEqual(true, off.get('ok'), String.valueOf(off));
        Assert.areEqual(true, loaded.get('centers')[0].get('Drafts_Off__c'), 'the loader reads that drafting is off');
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Assert.areEqual(false, [SELECT Drafts_Off__c FROM Kvell_Center__c WHERE Id = :center].Drafts_Off__c, 'Undo turns drafting back on');
    }

    // MSG-500
    @IsTest
    static void tellingTheRoomIsSavedOnTheCenterThroughTheDoorReadBackAndUndone() {
        User dana = admin('Dana');
        Id center = KvellTestLocations.here();
        Map<String, Object> turnedOn;
        Map<String, Object> undone;
        Map<String, List<SObject>> loaded;
        System.runAs(dana) {
            turnedOn = send(new Map<String, Object>{
                'label' => 'Turned on telling a room\'s other teachers about a cover', 'area' => 'Setup', 'action' => 'Changed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{
                    'op' => 'update', 'o' => 'Kvell_Center__c', 'id' => center, 'name' => 'Test Center', 'fields' => new Map<String, Object>{ 'Tell_Room__c' => true }
                } }
            });
            loaded = (Map<String, List<SObject>>) KvellController.loadCenter(MONDAY, MONDAY, null, null).get('records');
            undone = send(new Map<String, Object>{ 'undo' => turnedOn.get('entryId') });
        }
        Assert.areEqual(true, turnedOn.get('ok'), String.valueOf(turnedOn));
        Assert.areEqual(true, loaded.get('centers')[0].get('Tell_Room__c'), 'the loader reads that the room is told');
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Assert.areEqual(false, [SELECT Tell_Room__c FROM Kvell_Center__c WHERE Id = :center].Tell_Room__c, 'Undo turns it back off');
    }

    // SETUP-500 ACCESS-6
    @IsTest
    static void hoursForPayrollSettingsAreSavedOnTheCenterReadBackAndUndone() {
        User dana = admin('Dana');
        Id center = KvellTestLocations.here();
        Map<String, Object> turnedOn;
        Map<String, Object> undone;
        Map<String, List<SObject>> loaded;
        System.runAs(dana) {
            turnedOn = send(new Map<String, Object>{
                'label' => 'Turned on hours for payroll', 'area' => 'Setup', 'action' => 'Changed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{
                    'op' => 'update', 'o' => 'Kvell_Center__c', 'id' => center, 'name' => 'Test Center', 'fields' => new Map<String, Object>{
                        'Hours_For_Payroll__c' => true, 'Pay_Period__c' => 'Every two weeks', 'Pay_Period_From__c' => '2026-11-30', 'Breaks_In_Totals__c' => true
                    }
                } }
            });
            loaded = (Map<String, List<SObject>>) KvellController.loadCenter(MONDAY, MONDAY, null, null).get('records');
            undone = send(new Map<String, Object>{ 'undo' => turnedOn.get('entryId') });
        }
        Assert.areEqual(true, turnedOn.get('ok'), String.valueOf(turnedOn));
        SObject read = loaded.get('centers')[0];
        Assert.areEqual(true, read.get('Hours_For_Payroll__c'), 'the loader reads that hours for payroll are on');
        Assert.areEqual('Every two weeks', read.get('Pay_Period__c'));
        Assert.areEqual(Date.newInstance(2026, 11, 30), read.get('Pay_Period_From__c'));
        Assert.areEqual(true, read.get('Breaks_In_Totals__c'));
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Kvell_Center__c after = [SELECT Hours_For_Payroll__c, Pay_Period__c, Pay_Period_From__c, Breaks_In_Totals__c FROM Kvell_Center__c WHERE Id = :center];
        Assert.areEqual(false, after.Hours_For_Payroll__c, 'Undo turns it back off');
        Assert.isNull(after.Pay_Period__c);
        Assert.isNull(after.Pay_Period_From__c);
        Assert.areEqual(false, after.Breaks_In_Totals__c);
    }

    // HIST-8
    @IsTest
    static void undoNeverWritesOverANewerChangeAndOnlyTheAdminWhoMadeItCanUndo() {
        User dana = admin('Dana');
        User jordan = admin('Jordan');
        Kvell_Room__c toddlers = room('Toddlers 1');
        Map<String, Object> changed;
        System.runAs(dana) {
            changed = send(roomChange(toddlers.Id, 12, fresh()));
        }
        Id entryId = (Id) changed.get('entryId');
        Test.setCreatedDate(entryId, Datetime.now().addHours(-1));
        Map<String, Object> notTheirs;
        System.runAs(jordan) {
            notTheirs = send(new Map<String, Object>{ 'undo' => entryId });
            Assert.areEqual(true, send(roomChange(toddlers.Id, 14, fresh())).get('ok'));
        }
        Assert.areEqual('Only the admin who made a change can undo it.', notTheirs.get('message'));
        Map<String, Object> refused;
        System.runAs(dana) {
            refused = send(new Map<String, Object>{ 'undo' => entryId });
        }
        Assert.areEqual('changed', refused.get('kind'));
        Assert.isTrue(((String) refused.get('message')).startsWith('Jordan changed Toddlers 1 '), (String) refused.get('message'));
        Assert.isTrue(((String) refused.get('message')).endsWith(' after your change. Nothing was undone.'), (String) refused.get('message'));
        Assert.areEqual(14, room('Toddlers 1').Child_Count__c);
    }

    private static Map<String, Object> overrideChange(Id roomId, String seen) {
        return new Map<String, Object>{
            'label' => 'Marked Toddlers 1 fine on Monday, December 7, 9:00 AM to 10:15 AM', 'area' => 'Rooms', 'action' => 'Added', 'seen' => seen,
            'steps' => new List<Object>{ new Map<String, Object>{
                'op' => 'create', 'o' => 'Kvell_Override__c', 'ref' => 'r0', 'name' => 'Toddlers 1 marked fine',
                'fields' => new Map<String, Object>{
                    'Room__c' => roomId, 'Date__c' => '2026-12-07', 'Start_Time__c' => '09:00:00.000Z', 'End_Time__c' => '10:15:00.000Z', 'Note__c' => 'Field trip'
                }
            } }
        };
    }

    // ACT-60 ACT-61 ACCESS-33 HIST-1 HIST-6
    @IsTest
    static void aRoomMarkedFineGoesThroughTheDoorAndAnyAdminCanRemoveItOrUndoIt() {
        User dana = admin('Dana');
        User jordan = admin('Jordan');
        Kvell_Room__c toddlers = room('Toddlers 1');
        Map<String, Object> made;
        Map<String, Object> undone;
        System.runAs(dana) {
            made = send(overrideChange(toddlers.Id, fresh()));
            undone = send(new Map<String, Object>{ 'undo' => made.get('entryId') });
        }
        Assert.areEqual(true, made.get('ok'), String.valueOf(made));
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Override__c], 'undo takes the mark away');
        Map<String, Object> again;
        System.runAs(dana) {
            again = send(overrideChange(toddlers.Id, fresh()));
        }
        Kvell_Override__c mark = [SELECT Id, Room__c, Date__c, Start_Time__c, End_Time__c, Note__c, CreatedById FROM Kvell_Override__c];
        Assert.areEqual(Time.newInstance(10, 15, 0, 0), mark.End_Time__c);
        Assert.areEqual(dana.Id, mark.CreatedById, 'who marked it is Salesforce\'s to record');
        Kvell_Change__c entry = [SELECT Area__c, Action__c, Records__c FROM Kvell_Change__c WHERE Id = :(Id) again.get('entryId')];
        Assert.areEqual('Rooms', entry.Area__c);
        Assert.areEqual('Added', entry.Action__c);
        // Another admin removes Dana's mark (two admins, D93): through the door, kept in the history.
        Map<String, Object> removed;
        System.runAs(jordan) {
            removed = send(new Map<String, Object>{
                'label' => 'Removed the mark on Toddlers 1', 'area' => 'Rooms', 'action' => 'Removed', 'seen' => fresh(),
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Override__c', 'id' => mark.Id, 'name' => 'Toddlers 1 marked fine' } }
            });
        }
        Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Override__c]);
        // Times a mark can't have are refused by the same rules as a cover's, with nothing saved.
        Map<String, Object> backwards = overrideChange(toddlers.Id, fresh());
        Map<String, Object> step = (Map<String, Object>) ((List<Object>) backwards.get('steps'))[0];
        ((Map<String, Object>) step.get('fields')).put('End_Time__c', '08:00:00.000Z');
        Map<String, Object> refused;
        System.runAs(dana) {
            refused = send(backwards);
        }
        Assert.areEqual('refused', refused.get('kind'));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Override__c]);
    }

    // HIST-5 DATA-6
    @IsTest
    static void linksBecomeExactlyWhatIsWantedWorkedOutFromWhatIsHeldNow() {
        User dana = admin('Dana');
        Kvell_Room__c toddlers = room('Toddlers 1');
        Kvell_Age_Group__c infants = [SELECT Id FROM Kvell_Age_Group__c WHERE Name = 'Infants'];
        Map<String, Object> result;
        System.runAs(dana) {
            result = send(new Map<String, Object>{
                'label' => 'Changed Toddlers 1', 'area' => 'Rooms', 'action' => 'Changed', 'seen' => fresh(),
                'steps' => new List<Object>{
                    new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Room__c', 'ref' => 'r', 'fields' => new Map<String, Object>{ 'Name' => 'New Room', 'Active__c' => true, 'Child_Count__c' => 5, 'Nap_Start__c' => '12:30', 'Nap_End__c' => '14:00' } },
                    new Map<String, Object>{ 'op' => 'links', 'kind' => 'roomAgeGroups', 'parent' => '@r', 'wanted' => new List<Object>{ infants.Id, infants.Id } },
                    new Map<String, Object>{ 'op' => 'links', 'kind' => 'roomAgeGroups', 'parent' => toddlers.Id, 'wanted' => new List<Object>{ infants.Id } }
                }
            });
        }
        Assert.areEqual(true, result.get('ok'), String.valueOf(result));
        Id made = (Id) ((Map<String, Object>) result.get('ids')).get('r');
        Kvell_Room__c newRoom = [SELECT Nap_Start__c, Child_Count__c FROM Kvell_Room__c WHERE Id = :made];
        Assert.areEqual(Time.newInstance(12, 30, 0, 0), newRoom.Nap_Start__c);
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Room_Age_Group__c WHERE Room__c = :made]);
        List<Kvell_Room_Age_Group__c> held = [SELECT Age_Group__c, Unique_Key__c FROM Kvell_Room_Age_Group__c WHERE Room__c = :toddlers.Id];
        Assert.areEqual(1, held.size());
        Assert.areEqual(infants.Id, held[0].Age_Group__c);
        Assert.areEqual(toddlers.Id + ':' + infants.Id, held[0].Unique_Key__c);
    }

    // HIST-10
    @IsTest
    static void aProblemKvellCantExplainIsLoggedUnderASupportCodeAndNothingSaved() {
        User dana = admin('Dana');
        KvellDoor.failInTest = true;
        Map<String, Object> result;
        System.runAs(dana) {
            result = send(roomChange(room('Toddlers 1').Id, 12, fresh()));
        }
        Assert.areEqual('problem', result.get('kind'));
        String said = (String) result.get('message');
        Matcher m = Pattern.compile('For support: ([34679ACDEFGHJKMNPQRTUVWXY]{3}-[34679ACDEFGHJKMNPQRTUVWXY]{3})\\.$').matcher(said);
        Assert.isTrue(m.find(), said);
        Kvell_Support_Log__c log = [SELECT Code__c, Where__c, Detail__c, CreatedById FROM Kvell_Support_Log__c];
        Assert.areEqual(m.group(1), log.Code__c);
        Assert.areEqual('Changed Toddlers 1', log.Where__c);
        Assert.isTrue(log.Detail__c.contains('NullPointerException'));
        Assert.areEqual(dana.Id, log.CreatedById);
        Assert.areEqual(8, room('Toddlers 1').Child_Count__c);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c]);
    }

    // HIST-10
    @IsTest
    static void anUnreadableOrEmptyOrUnknownChangeIsRefusedInWords() {
        User dana = admin('Dana');
        System.runAs(dana) {
            Assert.areEqual('That didn\'t go through. Please reload the page and try again.', KvellController.applyChange('not json').get('message'));
            Assert.areEqual('There was nothing to save.', send(new Map<String, Object>{ 'seen' => fresh(), 'steps' => new List<Object>() }).get('message'));
            Assert.areEqual('That didn\'t go through. Please reload the page and try again.',
                send(new Map<String, Object>{ 'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'create' } } }).get('message'));
            Assert.areEqual('That change couldn\'t be made. Nothing was saved.', send(new Map<String, Object>{ 'seen' => fresh(), 'steps' => new List<Object>{
                new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Change__c', 'fields' => new Map<String, Object>() } } }).get('message'));
            Assert.areEqual('That change couldn\'t be made. Nothing was saved.', send(new Map<String, Object>{ 'seen' => fresh(), 'steps' => new List<Object>{
                new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Room__c', 'fields' => new Map<String, Object>{ 'Nope__c' => 1 } } } }).get('message'));
            Assert.areEqual('"9:3" isn\'t a time. Use hours and minutes, like 09:30.', send(new Map<String, Object>{ 'seen' => fresh(), 'steps' => new List<Object>{
                new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Room__c', 'fields' => new Map<String, Object>{ 'Name' => 'X', 'Nap_Start__c' => '9:3' } } } }).get('message'));
            Assert.areEqual('That change couldn\'t be made. Nothing was saved.', send(new Map<String, Object>{ 'seen' => fresh(), 'steps' => new List<Object>{
                new Map<String, Object>{ 'op' => 'explode' } } }).get('message'));
        }
    }

    // ACCESS-5 ACCESS-22
    @IsTest
    static void someoneWithoutKvellAdminCanNeitherChangeUndoNorReadTheHistory() {
        User outsider = admin(null);
        Kvell_Room__c toddlers = room('Toddlers 1');
        System.runAs(outsider) {
            Map<String, Object> result = send(roomChange(toddlers.Id, 12, fresh()));
            Assert.areEqual('refused', result.get('kind'));
            Assert.areEqual('You don\'t have access to Kvell. Ask your Salesforce administrator for the Kvell Admin permission set.', result.get('message'));
            try {
                KvellController.changesSince(null, null);
                Assert.fail('changesSince should refuse');
            } catch (AuraHandledException e) {
                Assert.isTrue(e.getMessage().startsWith('You don\'t have access to Kvell.'));
            }
            try {
                KvellController.loadHistory('2026-12-07', null, null);
                Assert.fail('loadHistory should refuse');
            } catch (AuraHandledException e) {
                Assert.isTrue(e.getMessage().startsWith('You don\'t have access to Kvell.'));
            }
        }
        Assert.areEqual(8, room('Toddlers 1').Child_Count__c);
    }

    // HIST-11
    @IsTest
    static void changesSinceGivesTheTimeNowAndWhatOthersChangedAfterIt() {
        User dana = admin('Dana');
        User jordan = admin('Jordan');
        Map<String, Object> first;
        System.runAs(dana) {
            first = KvellController.changesSince(null, null);
        }
        Assert.areEqual(0, ((List<Object>) first.get('entries')).size());
        Assert.areEqual(dana.Id, first.get('me'));
        String since = JSON.serialize(first.get('now')).replace('"', '');
        System.runAs(jordan) {
            send(coverChange(teacher('Avery Example').Id, room('Infants 3').Id, fresh()));
        }
        Map<String, Object> later;
        System.runAs(dana) {
            later = KvellController.changesSince(since, null);
        }
        List<Object> entries = (List<Object>) later.get('entries');
        Assert.areEqual(1, entries.size());
        Map<String, Object> e = (Map<String, Object>) entries[0];
        Assert.areEqual('Jordan', e.get('by'));
        Assert.areEqual(jordan.Id, e.get('byId'));
        Assert.areEqual('Covers', e.get('area'));
        Assert.areEqual('Added', e.get('action'));
    }

    // IMPORT-15 HIST-13
    @IsTest
    static void anImportsFileAndRowsAreKeptWithEachRecordAndSaidInTheHistory() {
        User dana = admin('Dana');
        Map<String, Object> change = roomChange(room('Toddlers 1').Id, 9, fresh());
        change.put('from', 'Rooms in Roster.xlsx, row 5');
        ((Map<String, Object>) ((List<Object>) change.get('steps'))[0]).put('from', 'Rooms in Roster.xlsx, row 5');
        Map<String, Object> history;
        System.runAs(dana) {
            Map<String, Object> made = send(change);
            Assert.areEqual(true, made.get('ok'), 'Refused: ' + made.get('message'));
            // It is undone as any other change, and the undoing isn't an import.
            Assert.areEqual(true, send(new Map<String, Object>{ 'undo' => made.get('entryId') }).get('ok'));
            history = KvellController.loadHistory(String.valueOf(Datetime.now().format('yyyy-MM-dd', 'America/New_York')), 'Rooms', null);
        }
        Set<Object> said = new Set<Object>();
        for (Object o : (List<Object>) history.get('entries')) said.add(((Map<String, Object>) o).get('from'));
        Assert.areEqual(new Set<Object>{ 'Rooms in Roster.xlsx, row 5', null }, said);
        Kvell_Change__c kept = [SELECT Records__c FROM Kvell_Change__c WHERE From_File__c != null];
        Map<String, Object> record = (Map<String, Object>) ((List<Object>) JSON.deserializeUntyped(kept.Records__c))[0];
        Assert.areEqual('Rooms in Roster.xlsx, row 5', record.get('from'));
        Assert.areEqual(8, room('Toddlers 1').Child_Count__c);
    }

    // IMPORT-15 SHOW-178: a row's long file name is cut by whole characters, so what is kept is never half an emoji.
    @IsTest
    static void anImportsLongFileNameIsCutWithoutSplittingAnEmoji() {
        User dana = admin('Dana');
        String seed = '\uD83C\uDF31';
        String row = 'x' + seed.repeat(250);
        Map<String, Object> change = roomChange(room('Toddlers 1').Id, 9, fresh());
        ((Map<String, Object>) ((List<Object>) change.get('steps'))[0]).put('from', row);
        System.runAs(dana) {
            Map<String, Object> made = send(change);
            Assert.areEqual(true, made.get('ok'), 'Refused: ' + made.get('message'));
        }
        Kvell_Change__c kept = [SELECT Records__c FROM Kvell_Change__c ORDER BY CreatedDate DESC, Id DESC LIMIT 1];
        Map<String, Object> record = (Map<String, Object>) ((List<Object>) JSON.deserializeUntyped(kept.Records__c))[0];
        Assert.areEqual('x' + seed.repeat(98) + '...', record.get('from'), '200 characters, never half an emoji');
    }

    // IMPORT-11: the most records an import sends at once (kvellImport's MOST_AT_ONCE), each a room with its age groups, is one save Salesforce takes.
    @IsTest
    static void aSaveOfFortyRoomsWithTheirAgeGroupsFits() {
        User dana = admin('Dana');
        Id toddlers = [SELECT Id FROM Kvell_Age_Group__c WHERE Name = 'Toddlers'].Id;
        Id infants = [SELECT Id FROM Kvell_Age_Group__c WHERE Name = 'Infants'].Id;
        List<Kvell_Room__c> rooms = new List<Kvell_Room__c>();
        for (Integer i = 0; i < 40; i++) rooms.add(new Kvell_Room__c(Center__c = KvellTestLocations.here(), Name = 'Room ' + i, Active__c = true, Child_Count__c = 8));
        insert rooms;
        List<Kvell_Room_Age_Group__c> links = new List<Kvell_Room_Age_Group__c>();
        for (Kvell_Room__c r : rooms) links.add(new Kvell_Room_Age_Group__c(Room__c = r.Id, Age_Group__c = infants, Unique_Key__c = r.Id + ':' + infants));
        insert links;
        // The most any one row costs: the room changed, one age group taken off and another added.
        List<Object> steps = new List<Object>();
        for (Kvell_Room__c r : rooms) {
            String row = 'Rooms in Roster.xlsx, row ' + (steps.size() / 2 + 2);
            steps.add(new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Room__c', 'id' => r.Id, 'name' => r.Name, 'fields' => new Map<String, Object>{ 'Child_Count__c' => 9 }, 'from' => row });
            steps.add(new Map<String, Object>{ 'op' => 'links', 'kind' => 'roomAgeGroups', 'parent' => r.Id, 'wanted' => new List<Object>{ toddlers }, 'name' => r.Name, 'from' => row });
        }
        Map<String, Object> change = new Map<String, Object>{ 'label' => 'Changed 40 rooms', 'area' => 'Rooms', 'action' => 'Changed', 'from' => 'Rooms in Roster.xlsx, rows 2 to 41', 'seen' => fresh(), 'steps' => steps };
        System.runAs(dana) {
            Test.startTest();
            Map<String, Object> made = send(change);
            Test.stopTest();
            Assert.areEqual(true, made.get('ok'), 'Refused: ' + made.get('message'));
        }
        Assert.areEqual(40, [SELECT COUNT() FROM Kvell_Room_Age_Group__c WHERE Age_Group__c = :toddlers AND Room__c IN :rooms]);
    }

    // HIST-6 HIST-12 HIST-13
    @IsTest
    static void theHistoryOfADayNewestFirstByAreaWithOlderEntriesSaidWhenNotShown() {
        User dana = admin('Dana');
        String today = String.valueOf(Datetime.now().date());
        Map<String, Object> all;
        Map<String, Object> rooms;
        Map<String, Object> undone;
        System.runAs(dana) {
            Map<String, Object> made = send(coverChange(teacher('Avery Example').Id, room('Infants 3').Id, fresh()));
            send(new Map<String, Object>{ 'undo' => made.get('entryId') });
            send(roomChange(room('Toddlers 1').Id, 9, fresh()));
            all = KvellController.loadHistory(String.valueOf(Datetime.now().format('yyyy-MM-dd', 'America/New_York')), null, null);
            rooms = KvellController.loadHistory(String.valueOf(Datetime.now().format('yyyy-MM-dd', 'America/New_York')), 'Rooms', null);
        }
        List<Object> entries = (List<Object>) all.get('entries');
        Assert.areEqual(3, entries.size());
        Assert.areEqual(false, all.get('more'));
        Set<String> labels = new Set<String>();
        Boolean sawUndone = false;
        for (Object o : entries) {
            Map<String, Object> e = (Map<String, Object>) o;
            labels.add((String) e.get('label'));
            if (e.get('label') == 'Added a cover') sawUndone = (Boolean) e.get('undone');
            Assert.isFalse(e.containsKey('records'), 'what a change touched never reaches a screen (D25)');
        }
        Assert.isTrue(labels.contains('Undid: added a cover'));
        Assert.isTrue(sawUndone);
        Assert.areEqual(1, ((List<Object>) rooms.get('entries')).size());
        // More than 200 that day: the newest 200, and `more` says older ones weren't shown.
        List<Kvell_Change__c> many = new List<Kvell_Change__c>();
        for (Integer i = 0; i < 201; i++) many.add(new Kvell_Change__c(Center__c = KvellTestLocations.here(), Label__c = 'Entry ' + i, Area__c = 'Setup', Action__c = 'Changed'));
        System.runAs(dana) {
            insert many;
            Map<String, Object> lots = KvellController.loadHistory(String.valueOf(Datetime.now().format('yyyy-MM-dd', 'America/New_York')), 'Setup', null);
            Assert.areEqual(200, ((List<Object>) lots.get('entries')).size());
            Assert.areEqual(true, lots.get('more'));
            try {
                KvellController.loadHistory('not a day', null, null);
                Assert.fail('a day that isn\'t one is refused');
            } catch (AuraHandledException e) {
                Assert.areEqual('Choose a day.', e.getMessage());
            }
            try {
                KvellController.loadHistory(today, 'Payroll', null);
                Assert.fail('an area that isn\'t one is refused');
            } catch (AuraHandledException e) {
                Assert.areEqual('Choose what to show.', e.getMessage());
            }
        }
    }

    // HIST-14
    @IsTest
    static void aSendIsKeptInTheHistoryAndCanNotBeUndone() {
        User dana = admin('Dana');
        Kvell_Teacher__c ana = teacher('Ana Example');
        Kvell_Message__c m = new Kvell_Message__c(Teacher__c = ana.Id, Date__c = MONDAY, Status__c = 'Draft', Channel__c = 'Copy', Body__c = 'Hello', Kind__c = 'New');
        insert m;
        Map<String, Object> undone;
        System.runAs(dana) {
            KvellController.sendMessages(new List<Id>{ m.Id }, 'Sent 1 message');
            Kvell_Change__c entry = [SELECT Id, Label__c, Area__c, Action__c FROM Kvell_Change__c];
            Assert.areEqual('Sent 1 message', entry.Label__c);
            Assert.areEqual('Messages', entry.Area__c);
            Assert.areEqual('Sent', entry.Action__c);
            undone = send(new Map<String, Object>{ 'undo' => entry.Id });
        }
        Assert.areEqual('Sent messages can\'t be taken back.', undone.get('message'));
        Assert.areEqual('Sent', [SELECT Status__c FROM Kvell_Message__c].Status__c);
    }

    // HIST-6
    @IsTest
    static void valuesTravelAsTheirOwnTypesAndBackAsPlainData() {
        Map<String, Schema.SObjectField> f = Schema.SObjectType.Kvell_Absence__c.fields.getMap();
        Assert.areEqual(Date.newInstance(2026, 12, 8), KvellDoor.typed(f.get('Date__c').getDescribe(), '2026-12-08'));
        Assert.areEqual(null, KvellDoor.typed(f.get('Date__c').getDescribe(), ''));
        Map<String, Schema.SObjectField> r = Schema.SObjectType.Kvell_Room__c.fields.getMap();
        Assert.areEqual(true, KvellDoor.typed(r.get('Active__c').getDescribe(), 'true'));
        Assert.areEqual(Decimal.valueOf('7'), KvellDoor.typed(r.get('Child_Count__c').getDescribe(), 7));
        Assert.areEqual('2026-12-08', KvellDoor.plain(Date.newInstance(2026, 12, 8)));
        Assert.areEqual('09:05:00.000Z', KvellDoor.plain(Time.newInstance(9, 5, 0, 0)));
        Assert.areEqual('2026-12-08T14:00:00.000Z', KvellDoor.plain(Datetime.newInstanceGmt(2026, 12, 8, 14, 0, 0)));
        Assert.areEqual('12:00 PM to 1:30 PM', KvellDoor.spoken(Time.newInstance(12, 0, 0, 0), Time.newInstance(13, 30, 0, 0)));
        Assert.isTrue(KvellDoor.when(Datetime.newInstanceGmt(2020, 1, 6, 15, 0, 0)).startsWith('on Mon, Jan 6 at 10:00 AM'));
        Assert.isTrue(Pattern.matches('[34679ACDEFGHJKMNPQRTUVWXY]{3}-[34679ACDEFGHJKMNPQRTUVWXY]{3}', KvellAnswers.supportCode('Testing', new NullPointerException())));
    }

    // DATA-42 R36
    @IsTest
    static void theCoverCheckReadsABlocksRepeatAsTheRulesDo() {
        Kvell_Usual_Block__c weekly = new Kvell_Usual_Block__c();
        Assert.isTrue(KvellDoor.repeatsOnto(weekly, MONDAY));
        Assert.isTrue(KvellDoor.repeatsOnto(new Kvell_Usual_Block__c(Repeats__c = 'Every Week'), MONDAY.addDays(7)));
        Kvell_Usual_Block__c chosen = new Kvell_Usual_Block__c(Repeats__c = 'On Chosen Dates', Dates__c = '2026-12-08, 2026-12-07');
        Assert.isTrue(KvellDoor.repeatsOnto(chosen, MONDAY));
        Assert.isFalse(KvellDoor.repeatsOnto(chosen, MONDAY.addDays(7)));
    }

    // DATA-42 R36 DATA-46
    @IsTest
    static void aBlockOnceEveryFewWeeksNeverAppliesAndDatesSplitAsEveryPartSplitsThem() {
        // D163: every 2, 3 or 4 weeks is no longer a repeat Kvell keeps: such a block never applies, as the rules flag it, never every week.
        for (String old : new List<String>{ 'Every 2 Weeks', 'Every 3 Weeks', 'Every 4 Weeks' }) {
            for (Integer w = 0; w < 4; w++) Assert.isFalse(KvellDoor.repeatsOnto(new Kvell_Usual_Block__c(Repeats__c = old), MONDAY.addDays(7 * w)));
        }
        // Commas, semicolons, spaces and line breaks all separate dates.
        Kvell_Usual_Block__c chosen = new Kvell_Usual_Block__c(Repeats__c = 'On Chosen Dates', Dates__c = '2026-12-01;2026-12-07\n2026-12-14 2026-12-21');
        for (Integer w = 0; w < 3; w++) Assert.isTrue(KvellDoor.repeatsOnto(chosen, MONDAY.addDays(7 * w)));
        Assert.isFalse(KvellDoor.repeatsOnto(chosen, MONDAY.addDays(1)));
        // Non-breaking and other Unicode spaces separate dates too, as JavaScript's \s does.
        Kvell_Usual_Block__c unicode = new Kvell_Usual_Block__c(Repeats__c = 'On Chosen Dates', Dates__c = '\u00A02026-12-01\u00A02026-12-07\u2003,\u202F2026-12-14\uFEFF');
        for (Integer d : new List<Integer>{ -6, 0, 7 }) Assert.isTrue(KvellDoor.repeatsOnto(unicode, MONDAY.addDays(d)));
        // One entry that isn't a date: the block never applies, as the rules flag it.
        Assert.isFalse(KvellDoor.repeatsOnto(new Kvell_Usual_Block__c(Repeats__c = 'On Chosen Dates', Dates__c = '2026-12-07, soon'), MONDAY));
        Assert.isFalse(KvellDoor.repeatsOnto(new Kvell_Usual_Block__c(Repeats__c = 'On Chosen Dates', Dates__c = '2026-12-07,2026-02-30'), MONDAY));
        Assert.isTrue(KvellDoor.isDateText('2026-12-07'));
        Assert.isFalse(KvellDoor.isDateText('2026-2-07'));
    }

    // DATA-50 R45
    @IsTest
    static void theCoverCheckReadsABlocksWeeksAsTheRulesDo() {
        // A cycle of 2 weeks, the week of Wed, Dec 9 numbered week 1: Kvell counts on from it, and back before it.
        String marks = '2026-12-09:1';
        Assert.areEqual(1, KvellDoor.weekOfCycle(2, marks, MONDAY));
        Assert.areEqual(1, KvellDoor.weekOfCycle(2, marks, MONDAY.addDays(6)));
        Assert.areEqual(2, KvellDoor.weekOfCycle(2, marks, MONDAY.addDays(7)));
        Assert.areEqual(2, KvellDoor.weekOfCycle(2, marks, MONDAY.addDays(-1)));
        // The last week numbered on or before the date wins; one the cycle doesn't have, or unreadable, is skipped.
        Assert.areEqual(1, KvellDoor.weekOfCycle(2, marks + ',2026-12-21:1', MONDAY.addDays(14)));
        Assert.areEqual(1, KvellDoor.weekOfCycle(2, marks + ',2026-12-21:5, soon:2', MONDAY.addDays(14)));
        // With no week numbered, the week of Monday, January 1, 2024 is week 1.
        Assert.areEqual(1, KvellDoor.weekOfCycle(4, null, Date.newInstance(2024, 1, 7)));
        Assert.areEqual(2, KvellDoor.weekOfCycle(4, '', Date.newInstance(2024, 1, 8)));
        Assert.areEqual(4, KvellDoor.weekOfCycle(4, '', Date.newInstance(2023, 12, 31)));
        Kvell_Usual_Block__c oddWeeks = new Kvell_Usual_Block__c(Weeks__c = '1, 3');
        Assert.isTrue(KvellDoor.repeatsOnto(oddWeeks, MONDAY, 4, marks));
        Assert.isFalse(KvellDoor.repeatsOnto(oddWeeks, MONDAY.addDays(7), 4, marks));
        Assert.isTrue(KvellDoor.repeatsOnto(oddWeeks, MONDAY.addDays(14), 4, marks));
        // Every week when the center repeats every week; never with a week the cycle doesn't have.
        Assert.isTrue(KvellDoor.repeatsOnto(oddWeeks, MONDAY.addDays(7), 1, marks));
        Assert.isTrue(KvellDoor.repeatsOnto(oddWeeks, MONDAY.addDays(7), null, marks));
        Assert.isFalse(KvellDoor.repeatsOnto(new Kvell_Usual_Block__c(Weeks__c = '1,5'), MONDAY, 4, marks));
        Assert.isFalse(KvellDoor.repeatsOnto(new Kvell_Usual_Block__c(Weeks__c = 'one'), MONDAY, 4, marks));
        // A block on chosen dates isn't read by its weeks.
        Assert.isTrue(KvellDoor.repeatsOnto(new Kvell_Usual_Block__c(Repeats__c = 'On Chosen Dates', Dates__c = '2026-12-14', Weeks__c = '1'), MONDAY.addDays(7), 2, marks));
    }

    // ---------- ID numbers (T23, D235, D280) ----------

    private static Map<String, Object> teacherStep(String name, String idNumber) {
        Map<String, Object> fields = new Map<String, Object>{ 'Name' => name, 'Role__c' => 'Assistant', 'Active__c' => true };
        if (idNumber != null) fields.put('Employee_Number__c', idNumber);
        return new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Teacher__c', 'name' => name, 'fields' => fields };
    }

    private static Map<String, Object> numberChange(String label, List<Object> steps) {
        return new Map<String, Object>{ 'label' => label, 'area' => 'Teachers', 'action' => 'Changed', 'seen' => fresh(), 'steps' => steps };
    }

    private static Map<String, Object> setNumber(Id teacherId, String name, String idNumber) {
        return new Map<String, Object>{
            'op' => 'update', 'o' => 'Kvell_Teacher__c', 'id' => teacherId, 'name' => name, 'fields' => new Map<String, Object>{ 'Employee_Number__c' => idNumber }
        };
    }

    private static String numberOf(String name) {
        return [SELECT Employee_Number__c FROM Kvell_Teacher__c WHERE Name = :name].Employee_Number__c;
    }

    // DATA-64 DATA-66
    @IsTest
    static void teachersWithNoNumberAreNumberedOldestFirstAndTheNewOnesThreeInOneChangeFollowInTheOrderOfItsSteps() {
        User dana = admin('Dana');
        Map<String, Object> result;
        System.runAs(dana) {
            result = send(numberChange('Added three teachers', new List<Object>{ teacherStep('Pat Test', null), teacherStep('Quinn Test', '4'), teacherStep('Rae Test', null) }));
        }
        Assert.areEqual(true, result.get('ok'), String.valueOf(result));
        // Ana and Avery were there first, with none: 1 and 2, before the three added; Quinn typed 4, so Rae skips it.
        Assert.areEqual('1', numberOf('Ana Example'));
        Assert.areEqual('2', numberOf('Avery Example'));
        Assert.areEqual('3', numberOf('Pat Test'));
        Assert.areEqual('4', numberOf('Quinn Test'));
        Assert.areEqual('5', numberOf('Rae Test'));
        Assert.areEqual(5L, lastMade());
    }

    /** The center's last ID number as the series' one record keeps it (0 when none). */
    private static Long lastMade() {
        List<Kvell_Id_Series__c> series = [SELECT Last__c FROM Kvell_Id_Series__c];
        Assert.isTrue(series.size() <= 1, 'one series record for the whole org');
        return series.isEmpty() || series[0].Last__c == null ? 0L : series[0].Last__c.longValue();
    }

    // DATA-64
    @IsTest
    static void twoChangesOneAfterAnotherNeverMakeOneNumberTwiceNorMakeAgainOneThatWasChanged() {
        User dana = admin('Dana');
        Map<String, Object> first;
        Map<String, Object> second;
        Map<String, Object> third;
        System.runAs(dana) {
            first = send(numberChange('Added Pat Test', new List<Object>{ teacherStep('Pat Test', null) }));
            Assert.areEqual(true, first.get('ok'), String.valueOf(first));
            Id pat = [SELECT Id FROM Kvell_Teacher__c WHERE Name = 'Pat Test'].Id;
            second = send(numberChange('Changed Pat Test', new List<Object>{ setNumber(pat, 'Pat Test', 'P-3') }));
            Assert.areEqual(true, second.get('ok'), String.valueOf(second));
            third = send(numberChange('Added Quinn Test', new List<Object>{ teacherStep('Quinn Test', null) }));
        }
        Assert.areEqual(true, third.get('ok'), String.valueOf(third));
        Assert.areEqual('P-3', numberOf('Pat Test'));
        Assert.areEqual('4', numberOf('Quinn Test')); // never 3 again
    }

    // DATA-65
    @IsTest
    static void numbersAreComparedAsTextIgnoringLetterCaseAndZerosAreNotIgnored() {
        User dana = admin('Dana');
        Id ana = teacher('Ana Example').Id;
        Id avery = teacher('Avery Example').Id;
        Map<String, Object> result;
        System.runAs(dana) {
            Assert.areEqual(true, send(numberChange('Changed Ana Example', new List<Object>{ setNumber(ana, 'Ana Example', ' A-7 ') })).get('ok'));
            result = send(numberChange('Changed Avery Example', new List<Object>{ setNumber(avery, 'Avery Example', 'a-7') }));
            Assert.areEqual(false, result.get('ok'));
            Assert.areEqual('Ana Example already has ID number A-7.', result.get('message'));
            Assert.areEqual(true, send(numberChange('Changed Avery Example', new List<Object>{ setNumber(avery, 'Avery Example', '007') })).get('ok'));
            Assert.areEqual(true, send(numberChange('Changed Ana Example', new List<Object>{ setNumber(ana, 'Ana Example', 'a-7') })).get('ok'), 'their own number, in another case');
            result = send(numberChange('Changed Avery Example', new List<Object>{ setNumber(avery, 'Avery Example', '  ') }));
            Assert.areEqual('Every teacher needs an ID number.', result.get('message'));
        }
        Assert.areEqual('a-7', numberOf('Ana Example'));
        Assert.areEqual('007', numberOf('Avery Example'));
    }

    // DATA-65 ACCESS-42
    @IsTest
    static void aNumberHeldAtALocationTheAdminCantOpenIsRefusedWithoutNamingTheTeacher() {
        User dana = admin('Dana');
        Id hidden = KvellTestLocations.forPeopleChosen('Private Center', 'America/New_York');
        insert new Kvell_Teacher__c(Center__c = hidden, Name = 'Hidden Example', Role__c = 'Lead', Active__c = true, Employee_Number__c = '77');
        Id ana = teacher('Ana Example').Id;
        Map<String, Object> result;
        System.runAs(dana) {
            result = send(numberChange('Changed Ana Example', new List<Object>{ setNumber(ana, 'Ana Example', '77') }));
        }
        Assert.areEqual(false, result.get('ok'));
        Assert.areEqual('Another teacher already has ID number 77.', result.get('message'));
    }

    // DATA-66 DATA-64
    @IsTest
    static void numberingTheTeachersAlreadyThereIsOneSeriesForEveryLocationAndCanBeRunAgain() {
        Id other = KvellTestLocations.add('Second Center', 'America/New_York');
        Id hidden = KvellTestLocations.forPeopleChosen('Private Center', 'America/New_York');
        insert new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = other, Name = 'Bea Example', Role__c = 'Lead', Active__c = true),
            new Kvell_Teacher__c(Center__c = hidden, Name = 'Cy Example', Role__c = 'Lead', Active__c = true, Employee_Number__c = '2')
        };
        Assert.areEqual(0, KvellIdNumbers.numberWaiting(), 'none are left waiting');
        Assert.areEqual('1', numberOf('Ana Example'));
        Assert.areEqual('3', numberOf('Avery Example')); // 2 is held at the private location
        Assert.areEqual('4', numberOf('Bea Example'));
        Assert.areEqual('2', numberOf('Cy Example'));
        Assert.areEqual(4L, lastMade());
        Assert.areEqual(0, KvellIdNumbers.numberWaiting());
    }

    // DATA-66: the deploy step finishes everyone, or says how many are left
    @IsTest
    static void numberingTheTeachersAlreadyThereSaysHowManyAreStillWaitingWhenThereWereTooManyForOneRun() {
        KvellIdNumbers.setMostNumbered(1);
        Assert.areEqual(0, KvellIdNumbers.numberWaiting(), 'two passes of one teacher each number both');
        insert new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Bea Example', Role__c = 'Lead', Active__c = true),
            new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Cy Example', Role__c = 'Lead', Active__c = true),
            new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Di Example', Role__c = 'Lead', Active__c = true)
        };
        Assert.areEqual(1, KvellIdNumbers.numberWaiting(), 'one is still waiting: run it again');
        Assert.areEqual(0, KvellIdNumbers.numberWaiting());
        Assert.areEqual(5L, lastMade());
    }

    // DATA-66: what looking for teachers with no number costs a change, of the 100 queries Salesforce allows it
    @IsTest
    static void numberingCostsAChangeOneQueryWhenEveryTeacherHasOneAndFewWhenOneHasNot() {
        teacher('Ana Example');
        KvellIdNumbers.reset();
        Integer before = Limits.getQueries();
        Assert.isTrue(KvellIdNumbers.numberLegacy() > 0);
        Assert.isTrue(Limits.getQueries() - before <= 3, 'asked, locked, read: ' + (Limits.getQueries() - before));
        KvellIdNumbers.reset();
        before = Limits.getQueries();
        Assert.areEqual(0, KvellIdNumbers.numberLegacy());
        Assert.areEqual(1, Limits.getQueries() - before);
    }

    // DATA-64, M1: numbering teachers who had none is not a change an admin's read could see
    @IsTest
    static void editingATeacherWhoHadNoNumberIsNotRefusedAsChangedSinceTheAdminReadThem() {
        User dana = admin('Dana');
        Id ana = teacher('Ana Example').Id;
        nextSecond(); // the test's own records saved before the read, never in its second (HIST-3)
        String seen = seenNow();
        nextSecond();
        Map<String, Object> result;
        System.runAs(dana) {
            result = send(new Map<String, Object>{
                'label' => 'Changed Ana Example', 'area' => 'Teachers', 'action' => 'Changed', 'seen' => seen,
                'steps' => new List<Object>{ new Map<String, Object>{
                    'op' => 'update', 'o' => 'Kvell_Teacher__c', 'id' => ana, 'name' => 'Ana Example', 'fields' => new Map<String, Object>{ 'Mobile__c' => '555-0100' }
                } }
            });
        }
        Assert.areEqual(true, result.get('ok'), String.valueOf(result));
        Assert.areEqual('1', numberOf('Ana Example'));
        Assert.areEqual('555-0100', [SELECT Mobile__c FROM Kvell_Teacher__c WHERE Id = :ana].Mobile__c);
    }

    // DATA-64: someone else's save after the admin read them is still refused for a teacher this change numbered
    @IsTest
    static void aTeacherSomeoneElseSavedAfterTheAdminReadThemIsStillRefusedEvenWhenThisChangeNumberedThem() {
        User dana = admin('Dana');
        User jordan = admin('Jordan');
        Id ana = teacher('Ana Example').Id;
        String seen = seenNow();
        nextSecond();
        System.runAs(jordan) {
            update new Kvell_Teacher__c(Id = ana, Mobile__c = '555-0199');
        }
        Map<String, Object> result;
        System.runAs(dana) {
            result = send(new Map<String, Object>{
                'label' => 'Changed Ana Example', 'area' => 'Teachers', 'action' => 'Changed', 'seen' => seen,
                'steps' => new List<Object>{ new Map<String, Object>{
                    'op' => 'update', 'o' => 'Kvell_Teacher__c', 'id' => ana, 'name' => 'Ana Example', 'fields' => new Map<String, Object>{ 'Mobile__c' => '555-0100' }
                } }
            });
        }
        Assert.areEqual('changed', result.get('kind'), String.valueOf(result));
        // Jordan, who changed them, not Dana, whose change numbered them first.
        Assert.isTrue(String.valueOf(result.get('message')).startsWith('Jordan changed '), String.valueOf(result.get('message')));
        Assert.areEqual('555-0199', [SELECT Mobile__c FROM Kvell_Teacher__c WHERE Id = :ana].Mobile__c);
        Assert.isNull(numberOf('Ana Example'), 'nothing was saved, so nobody was numbered');
    }

    // DATA-65, M2: an Undo never puts an empty ID number back
    @IsTest
    static void anUndoThatWouldPutAnEmptyIdNumberBackIsRefused() {
        User dana = admin('Dana');
        Id ana = teacher('Ana Example').Id;
        Map<String, Object> first;
        Map<String, Object> undone;
        System.runAs(dana) {
            first = send(numberChange('Changed Ana Example', new List<Object>{ setNumber(ana, 'Ana Example', 'A-1') }));
            Assert.areEqual(true, first.get('ok'), String.valueOf(first));
            Kvell_Change__c entry = [SELECT Records__c FROM Kvell_Change__c WHERE Id = :(Id) first.get('entryId')];
            List<Object> records = (List<Object>) JSON.deserializeUntyped(entry.Records__c);
            ((Map<String, Object>) ((Map<String, Object>) records[0]).get('before')).put('Employee_Number__c', '');
            entry.Records__c = JSON.serialize(records);
            update entry;
            undone = send(new Map<String, Object>{ 'undo' => first.get('entryId'), 'label' => 'Undo' });
        }
        Assert.areEqual(false, undone.get('ok'), String.valueOf(undone));
        Assert.areEqual('Every teacher needs an ID number.', undone.get('message'));
        Assert.areEqual('A-1', numberOf('Ana Example'));
    }

    // DATA-64, S1, S2: the last is kept apart from every location: nothing on a location is saved, and removing a location keeps it
    @IsTest
    static void theLastNumberIsKeptInOneRecordApartFromTheLocationsAndSavingItNeverChangesALocation() {
        User dana = admin('Dana');
        Datetime centerSaved = [SELECT LastModifiedDate FROM Kvell_Center__c].LastModifiedDate;
        nextSecond();
        System.runAs(dana) {
            Assert.areEqual(true, send(numberChange('Added Pat Test', new List<Object>{ teacherStep('Pat Test', null) })).get('ok'));
        }
        Assert.areEqual(3L, lastMade());
        Assert.areEqual(centerSaved, [SELECT LastModifiedDate FROM Kvell_Center__c].LastModifiedDate, 'a location was not saved');
    }

    // DATA-64: the first time ever, the one record is made; a second change finds and keeps it
    @IsTest
    static void theSeriesRecordIsMadeTheFirstTimeAndOnlyOnce() {
        User dana = admin('Dana');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Id_Series__c]);
        System.runAs(dana) {
            Assert.areEqual(true, send(numberChange('Added Pat Test', new List<Object>{ teacherStep('Pat Test', null) })).get('ok'));
            Assert.areEqual(true, send(numberChange('Added Quinn Test', new List<Object>{ teacherStep('Quinn Test', null) })).get('ok'));
        }
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Id_Series__c]);
        Assert.areEqual(4L, lastMade());
    }

    // DATA-64: a record that already exists with another change's first save (the loser of two first adds) is read, not made twice
    @IsTest
    static void aSeriesRecordAnotherChangeJustMadeIsReadAndNotMadeAgain() {
        User dana = admin('Dana');
        insert new Kvell_Id_Series__c(Name = 'Center', Key__c = 'center', Last__c = 40);
        System.runAs(dana) {
            Assert.areEqual(true, send(numberChange('Added Pat Test', new List<Object>{ teacherStep('Pat Test', null) })).get('ok'));
        }
        Assert.areEqual('43', numberOf('Pat Test')); // Ana 41 and Avery 42 first
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Id_Series__c]);
        Assert.areEqual(43L, lastMade());
    }

    // DATA-64: when Salesforce can't lock the record, the admin is told in plain words and nothing is saved
    @IsTest
    static void whenTheSeriesRecordIsHeldByAnotherChangeTheAdminIsToldAndNothingIsSaved() {
        User dana = admin('Dana');
        Map<String, Object> result;
        KvellIdNumbers.busyInTest = true;
        System.runAs(dana) {
            result = send(numberChange('Added Pat Test', new List<Object>{ teacherStep('Pat Test', null) }));
        }
        Assert.areEqual(false, result.get('ok'), String.valueOf(result));
        Assert.areEqual('Someone is adding or numbering teachers right now, so nothing was saved. Please try again in a moment.', result.get('message'));
        // KIND-13: in the center's word.
        Map<String, Object> change = numberChange('Added Pat Test', new List<Object>{ teacherStep('Pat Test', null) });
        change.put('words', new Map<String, Object>{ 'teacher' => 'educator' });
        System.runAs(dana) {
            result = send(change);
        }
        Assert.areEqual('Someone is adding or numbering educators right now, so nothing was saved. Please try again in a moment.', result.get('message'));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Teacher__c WHERE Name = 'Pat Test']);
    }

    // DATA-64, S4: past 15 digits no more are made
    @IsTest
    static void whenThereIsNoRoomForAnotherNumberTheAdminIsToldToTypeOne() {
        User dana = admin('Dana');
        insert new Kvell_Id_Series__c(Name = 'Center', Key__c = 'center', Last__c = 999999999999999L);
        update new List<Kvell_Teacher__c>{ new Kvell_Teacher__c(Id = teacher('Ana Example').Id, Employee_Number__c = 'x1'), new Kvell_Teacher__c(Id = teacher('Avery Example').Id, Employee_Number__c = 'x2') };
        Map<String, Object> result;
        System.runAs(dana) {
            result = send(numberChange('Added Pat Test', new List<Object>{ teacherStep('Pat Test', null) }));
        }
        Assert.areEqual(false, result.get('ok'), String.valueOf(result));
        Assert.areEqual('Kvell can\'t make another ID number. Type one instead. Nothing was saved.', result.get('message'));
        Assert.areEqual(999999999999999L, lastMade());
    }

    // DATA-66 DATA-65
    @IsTest
    static void twoTeachersHoldingOneTypedNumberEachKeepItAndCanBeSavedOtherwise() {
        User dana = admin('Dana');
        List<Kvell_Teacher__c> both = [SELECT Id, Name FROM Kvell_Teacher__c ORDER BY Name];
        for (Kvell_Teacher__c t : both) t.Employee_Number__c = '9';
        update both;
        Map<String, Object> result;
        System.runAs(dana) {
            result = send(numberChange('Changed Ana Example', new List<Object>{ new Map<String, Object>{
                'op' => 'update', 'o' => 'Kvell_Teacher__c', 'id' => both[0].Id, 'name' => 'Ana Example',
                'fields' => new Map<String, Object>{ 'Mobile__c' => '555-0100', 'Employee_Number__c' => '9' }
            } }));
        }
        Assert.areEqual(true, result.get('ok'), String.valueOf(result));
        Assert.areEqual('9', numberOf('Ana Example'));
        Assert.areEqual('9', numberOf('Avery Example'));
    }
}
