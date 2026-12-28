/**
 * Tests for KvellController. Every record here is invented. They run in Kvell's org on every
 * deploy (salesforce/skills/deploy-to-org). The comment above each test names the protocol statements it
 * proves (docs/protocol/README.md).
 */
@IsTest
private class KvellControllerTest {
    private static final Date MONDAY = Date.newInstance(2026, 12, 7);

    /**
     * An admin with only Kvell's permission set, so the tests check what the set really grants.
     * Made first in a test, before any Kvell record is inserted, and those inserts go inside
     * System.runAs: a user and a permission set assignment are setup records, and Salesforce
     * refuses setup and other records saved together in one transaction (MIXED_DML_OPERATION).
     */
    private static User admin() {
        User u = standardUser();
        PermissionSet kvell = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'];
        insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = kvell.Id);
        return u;
    }

    /** The records loadCenter answers with. */
    private static Map<String, List<SObject>> loaded(Date fromDate, Date toDate) {
        return (Map<String, List<SObject>>) KvellController.loadCenter(fromDate, toDate, null, null).get('records');
    }

    /** A Salesforce user without Kvell Admin. */
    private static User standardUser() {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvusr', Email = 'kvell.user@example.invalid', EmailEncodingKey = 'UTF-8',
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.user.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        insert u;
        return u;
    }

    private static Time at(Integer hour, Integer minute) {
        return Time.newInstance(hour, minute, 0, 0);
    }

    @TestSetup
    static void makeCenter() {
        insert new Kvell_Center__c(
            Name = 'Test Center', Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0),
            Open_Weekdays__c = 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c = 'America/New_York'
        );
        Kvell_Age_Group__c toddlers = new Kvell_Age_Group__c(Center__c = KvellTestLocations.here(), Name = 'Toddlers', Children_Per_Teacher__c = 4);
        insert toddlers;
        Kvell_Room__c room = new Kvell_Room__c(Center__c = KvellTestLocations.here(), Name = 'Toddlers 1', Active__c = true, Child_Count__c = 8);
        insert room;
        insert new Kvell_Room_Age_Group__c(Room__c = room.Id, Age_Group__c = toddlers.Id);
        Kvell_Teacher__c ana = new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Ana Example', Role__c = 'Lead', Active__c = true);
        insert ana;
        insert new Kvell_Usual_Block__c(
            Teacher__c = ana.Id, Kind__c = 'Room', Room__c = room.Id, Weekday__c = 'Monday',
            Start_Time__c = Time.newInstance(7, 0, 0, 0), End_Time__c = Time.newInstance(18, 0, 0, 0)
        );
        insert new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = MONDAY);
        insert new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = MONDAY.addDays(30));
        Kvell_Special_Day__c trip = new Kvell_Special_Day__c(Center__c = KvellTestLocations.here(), Name = 'Trip', Date__c = MONDAY, Closed__c = true);
        insert trip;
        insert new Kvell_Special_Day_Room__c(Special_Day__c = trip.Id, Room__c = room.Id);
    }

    // ACT-3
    // DATA-43
    @IsTest
    static void loadsSetupAndOnlyDatedRecordsInRange() {
        User kvellAdmin = admin();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Kvell_Room__c room = [SELECT Id FROM Kvell_Room__c LIMIT 1];
        Date sunday = MONDAY.addDays(6);
        Map<String, List<SObject>> result;
        System.runAs(kvellAdmin) {
            List<Kvell_Cover__c> covers = new List<Kvell_Cover__c>();
            // the first day, the last day, the day before and the day after
            for (Date d : new List<Date>{ MONDAY, sunday, MONDAY.addDays(-1), sunday.addDays(1) }) {
                covers.add(new Kvell_Cover__c(Teacher__c = ana.Id, Room__c = room.Id, Date__c = d, Start_Time__c = at(9, 0), End_Time__c = at(10, 0)));
            }
            insert covers;
            insert new List<Kvell_Usual_Block__c>{
                // ended the day before the first date, and starting the day after the last (held: DATA-43)
                new Kvell_Usual_Block__c(Teacher__c = ana.Id, Kind__c = 'Break', Weekday__c = 'Tuesday',
                    Start_Time__c = at(12, 0), End_Time__c = at(12, 30), Effective_Until__c = MONDAY.addDays(-1)),
                new Kvell_Usual_Block__c(Teacher__c = ana.Id, Kind__c = 'Break', Weekday__c = 'Tuesday',
                    Start_Time__c = at(12, 0), End_Time__c = at(12, 30), Effective_From__c = sunday.addDays(1)),
                // starting on the last date and ending on the first: both in range
                new Kvell_Usual_Block__c(Teacher__c = ana.Id, Kind__c = 'Planning', Weekday__c = 'Wednesday',
                    Start_Time__c = at(13, 0), End_Time__c = at(14, 0), Effective_From__c = sunday),
                new Kvell_Usual_Block__c(Teacher__c = ana.Id, Kind__c = 'Planning', Weekday__c = 'Thursday',
                    Start_Time__c = at(13, 0), End_Time__c = at(14, 0), Effective_Until__c = MONDAY)
            };
            result = loaded(MONDAY, sunday);
        }
        Assert.areEqual(1, result.get('centers').size());
        Assert.areEqual(1, result.get('rooms').size());
        Assert.areEqual(1, result.get('roomAgeGroups').size());
        Assert.areEqual(1, result.get('absences').size(), 'the absence 30 days later is out of range');
        Assert.areEqual(1, result.get('specialDayRooms').size());
        Set<Date> coverDates = new Set<Date>();
        for (SObject c : result.get('covers')) coverDates.add((Date) c.get('Date__c'));
        Assert.areEqual(new Set<Date>{ MONDAY, sunday }, coverDates, 'covers the day before and after are left out');
        Assert.areEqual(2, result.get('covers').size());
        Set<String> blocks = new Set<String>();
        for (SObject b : result.get('usualBlocks')) blocks.add((String) b.get('Kind__c') + ' ' + (String) b.get('Weekday__c'));
        Assert.areEqual(new Set<String>{ 'Room Monday', 'Planning Wednesday', 'Planning Thursday', 'Break Tuesday' }, blocks,
            'usual blocks ended before the first date are left out; one starting after the last comes (DATA-43)');
        Assert.areEqual(4, result.get('usualBlocks').size());
        System.runAs(kvellAdmin) {
            Assert.isNotNull(KvellController.loadCenter(MONDAY, MONDAY.addDays(62), null, null), '62 days apart is allowed');
        }
    }

    // DATA-43
    @IsTest
    static void loadsANewSchoolYearsFirstMonthOfCovers() {
        User kvellAdmin = admin();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Kvell_Room__c room = [SELECT Id FROM Kvell_Room__c LIMIT 1];
        Date firstDay = MONDAY.addDays(90);
        Map<String, List<SObject>> result;
        Map<String, List<SObject>> without;
        System.runAs(kvellAdmin) {
            List<Kvell_Cover__c> covers = new List<Kvell_Cover__c>();
            // in the window, the day before the first day, the first day, 31 days after it, and 32 days after
            for (Date d : new List<Date>{ MONDAY, firstDay.addDays(-1), firstDay, firstDay.addDays(31), firstDay.addDays(32) }) {
                covers.add(new Kvell_Cover__c(Teacher__c = ana.Id, Room__c = room.Id, Date__c = d, Start_Time__c = at(9, 0), End_Time__c = at(10, 0)));
            }
            insert covers;
            result = (Map<String, List<SObject>>) KvellController.loadCenter(MONDAY, MONDAY.addDays(6), null, firstDay).get('records');
            without = (Map<String, List<SObject>>) KvellController.loadCenter(MONDAY, MONDAY.addDays(6), null, null).get('records');
        }
        Set<Date> dates = new Set<Date>();
        for (SObject c : result.get('covers')) dates.add((Date) c.get('Date__c'));
        Assert.areEqual(new Set<Date>{ MONDAY, firstDay, firstDay.addDays(31) }, dates, 'the window, and the first day to 31 days after: bounded both ways');
        Assert.areEqual(1, without.get('covers').size(), 'with no new school year, only the window');
    }

    // DATA-25 DATA-26 R23 R24 R26
    @IsTest
    static void loadsRoomHoursAndRepeatsReachingTheDatesButNoDailyCounts() {
        User kvellAdmin = admin();
        Kvell_Room__c room = [SELECT Id FROM Kvell_Room__c LIMIT 1];
        Map<String, List<SObject>> result;
        System.runAs(kvellAdmin) {
            update new Kvell_Room__c(Id = room.Id, Open_Time__c = at(6, 30), Close_Time__c = at(18, 30));
            insert new List<Kvell_Special_Day__c>{
                // began three weeks before and repeats into the dates asked for
                new Kvell_Special_Day__c(Center__c = KvellTestLocations.here(), Name = 'Friday early close', Date__c = MONDAY.addDays(-17), Close_Time__c = at(15, 30),
                    Repeat_Until__c = MONDAY.addDays(60), Skipped_Dates__c = String.valueOf(MONDAY.addDays(4))),
                // ended before them: every special day loads (SETUP-13)
                new Kvell_Special_Day__c(Center__c = KvellTestLocations.here(), Name = 'Old repeat', Date__c = MONDAY.addDays(-30), Closed__c = true, Repeat_Until__c = MONDAY.addDays(-2))
            };
            // Daily counts may sit in Salesforce, harmless: they are never loaded.
            insert new Kvell_Daily_Count__c(Room__c = room.Id, Date__c = MONDAY, Count__c = 6);
            result = loaded(MONDAY, MONDAY.addDays(6));
        }
        Kvell_Room__c loaded = (Kvell_Room__c) result.get('rooms')[0];
        Assert.areEqual(at(6, 30), loaded.Open_Time__c);
        Assert.areEqual(at(18, 30), loaded.Close_Time__c);
        Set<String> names = new Set<String>();
        for (SObject d : result.get('specialDays')) names.add((String) d.get('Name'));
        Assert.areEqual(new Set<String>{ 'Trip', 'Friday early close', 'Old repeat' }, names, 'every repeat loads, ended or not');
        for (SObject d : result.get('specialDays')) {
            if (d.get('Name') == 'Friday early close') {
                Assert.areEqual(MONDAY.addDays(60), (Date) d.get('Repeat_Until__c'));
                Assert.areEqual(String.valueOf(MONDAY.addDays(4)), (String) d.get('Skipped_Dates__c'));
            }
        }
        Assert.isFalse(result.containsKey('dailyCounts'), 'daily counts are not read (R26)');
    }

    // LEAVE-12
    @IsTest
    static void loadsEveryRequestNotYetAcceptedWhateverItsDates() {
        User kvellAdmin = admin();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Map<String, List<SObject>> result;
        System.runAs(kvellAdmin) {
            insert new List<Kvell_Request__c>{
                new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Set aside', Text__c = 'Can I have a day off?'),
                new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Set aside', Text__c = 'Out in spring', Start_Date__c = MONDAY.addDays(120)),
                new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'New', Text__c = 'Out next year', Start_Date__c = MONDAY.addDays(300)),
                new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Accepted', Text__c = 'Out this week', Start_Date__c = MONDAY.addDays(1)),
                new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Accepted', Text__c = 'Out last month', Start_Date__c = MONDAY.addDays(-30)),
                new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Replaced', Text__c = 'Out in spring, first try', Start_Date__c = MONDAY.addDays(120))
            };
            result = loaded(MONDAY, MONDAY.addDays(6));
        }
        Set<String> texts = new Set<String>();
        for (SObject r : result.get('requests')) texts.add((String) r.get('Text__c'));
        Assert.areEqual(new Set<String>{ 'Can I have a day off?', 'Out in spring', 'Out next year', 'Out this week' }, texts,
            'set aside and new requests load whatever their dates; accepted ones before the range and replaced ones outside it do not');
    }

    // LEAVE-25
    @IsTest
    static void loadsAcceptedRequestsStillToComeOrRunningSoALaterOneCanBeCompared() {
        User kvellAdmin = admin();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Map<String, List<SObject>> result;
        System.runAs(kvellAdmin) {
            insert new List<Kvell_Request__c>{
                new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Accepted', Text__c = 'Out in spring', Start_Date__c = MONDAY.addDays(120)),
                new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Accepted', Text__c = 'Out since last week',
                    Start_Date__c = MONDAY.addDays(-5), End_Date__c = MONDAY.addDays(1)),
                new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Accepted', Text__c = 'Out the week before',
                    Start_Date__c = MONDAY.addDays(-9), End_Date__c = MONDAY.addDays(-1))
            };
            result = loaded(MONDAY, MONDAY.addDays(6));
        }
        Set<String> texts = new Set<String>();
        for (SObject r : result.get('requests')) {
            texts.add((String) r.get('Text__c'));
            Assert.isNotNull(r.get('CreatedDate'), 'when each was added is loaded, for "the request added Fri, Dec 4"');
            Assert.areEqual(false, r.get('Separate__c'));
        }
        Assert.areEqual(new Set<String>{ 'Out in spring', 'Out since last week' }, texts,
            'accepted requests still to come or still running load; one that ended before the range does not');
    }

    // LEAVE-27
    @IsTest
    static void loadsTheEarlierRequestALoadedOneChangesAndEachAbsencesRequest() {
        User kvellAdmin = admin();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Map<String, List<SObject>> result;
        Kvell_Request__c earlier = new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'Replaced',
            Text__c = 'Out last month', Start_Date__c = MONDAY.addDays(-30));
        System.runAs(kvellAdmin) {
            insert earlier;
            insert new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'New', Text__c = 'Make that a week later',
                Replaces__c = earlier.Id);
            insert new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = MONDAY.addDays(2), Request__c = earlier.Id);
            result = loaded(MONDAY, MONDAY.addDays(6));
        }
        Map<String, SObject> byText = new Map<String, SObject>();
        for (SObject r : result.get('requests')) byText.put((String) r.get('Text__c'), r);
        Assert.areEqual(new Set<String>{ 'Out last month', 'Make that a week later' }, byText.keySet(),
            'the replaced request loads because a loaded one changes it, though its dates are before the range');
        Assert.areEqual(earlier.Id, byText.get('Make that a week later').get('Replaces__c'));
        Assert.areEqual(2, result.get('requests').size(), 'each request once');
        Boolean linkedAbsence = false;
        for (SObject a : result.get('absences')) linkedAbsence = linkedAbsence || a.get('Request__c') == earlier.Id;
        Assert.isTrue(linkedAbsence, 'an absence says which request recorded it');
    }

    // ACT-63
    @IsTest
    static void loadsTheRoomsMarkedFineInRangeWithWhoMarkedThem() {
        User kvellAdmin = admin();
        Kvell_Room__c room = [SELECT Id FROM Kvell_Room__c LIMIT 1];
        Map<String, List<SObject>> result;
        System.runAs(kvellAdmin) {
            insert new List<Kvell_Override__c>{
                new Kvell_Override__c(Room__c = room.Id, Date__c = MONDAY, Start_Time__c = at(9, 0), End_Time__c = at(10, 15), Note__c = 'Field trip'),
                new Kvell_Override__c(Room__c = room.Id, Date__c = MONDAY.addDays(7), Start_Time__c = at(9, 0), End_Time__c = at(10, 0))
            };
            result = loaded(MONDAY, MONDAY.addDays(6));
        }
        Assert.areEqual(1, result.get('overrides').size(), 'a mark on a date out of range is left out');
        Kvell_Override__c mark = (Kvell_Override__c) result.get('overrides')[0];
        Assert.areEqual(room.Id, mark.Room__c);
        Assert.areEqual(at(10, 15), mark.End_Time__c);
        Assert.areEqual('Field trip', mark.Note__c);
        Assert.areEqual(kvellAdmin.Id, mark.CreatedById);
        Assert.areEqual('Example', mark.CreatedBy.Name, 'who marked it travels with it');
    }

    // SETUP-13
    @IsTest
    static void loadsEverySpecialDayWhateverItsDateWithItsRooms() {
        User kvellAdmin = admin();
        Kvell_Room__c room = [SELECT Id FROM Kvell_Room__c LIMIT 1];
        Map<String, List<SObject>> result;
        System.runAs(kvellAdmin) {
            Kvell_Special_Day__c winterBreak = new Kvell_Special_Day__c(Center__c = KvellTestLocations.here(), Name = 'Winter break', Date__c = MONDAY.addDays(120), Closed__c = true);
            Kvell_Special_Day__c lastWeek = new Kvell_Special_Day__c(Center__c = KvellTestLocations.here(), Name = 'Last week', Date__c = MONDAY.addDays(-7), Closed__c = true);
            insert new List<Kvell_Special_Day__c>{ winterBreak, lastWeek };
            insert new Kvell_Special_Day_Room__c(Special_Day__c = winterBreak.Id, Room__c = room.Id);
            result = loaded(MONDAY, MONDAY.addDays(6));
        }
        Set<String> names = new Set<String>();
        for (SObject d : result.get('specialDays')) names.add((String) d.get('Name'));
        Assert.areEqual(new Set<String>{ 'Trip', 'Winter break', 'Last week' }, names,
            'special days load whatever their dates, however far ahead or behind');
        Assert.areEqual(2, result.get('specialDayRooms').size(), 'and their rooms with them');
    }

    // ACT-3
    @IsTest
    static void refusesAMissingBackwardsOrTooLongRange() {
        User kvellAdmin = admin();
        for (List<Date> range : new List<List<Date>>{
            new List<Date>{ null, MONDAY },
            new List<Date>{ MONDAY, null },
            new List<Date>{ MONDAY, MONDAY.addDays(-1) },
            new List<Date>{ MONDAY, MONDAY.addDays(63) }
        }) {
            try {
                System.runAs(kvellAdmin) {
                    KvellController.loadCenter(range[0], range[1], null, null);
                }
                Assert.fail('expected a refusal for ' + range);
            } catch (AuraHandledException e) {
                Assert.areEqual('Choose a date range of up to two months.', e.getMessage(), String.valueOf(range));
            }
        }
    }

    // HIST-3
    @IsTest
    static void loadingAnswersSalesforcesTimeReadBeforeTheRecords() {
        User kvellAdmin = admin();
        Datetime before = Datetime.now();
        Map<String, Object> answer;
        System.runAs(kvellAdmin) {
            answer = KvellController.loadCenter(MONDAY, MONDAY.addDays(6), null, null);
        }
        Datetime now = (Datetime) answer.get('now');
        Assert.isTrue(now >= before && now <= Datetime.now(), 'the time is Salesforce\'s, read with the records');
        Assert.areEqual(kvellAdmin.Id, answer.get('me'));
        Assert.isTrue(((Map<String, List<SObject>>) answer.get('records')).containsKey('covers'));
    }

    // ACCESS-5
    @IsTest
    static void someoneWithoutKvellAdminCanNotLoad() {
        User outsider = standardUser();
        Boolean loaded = true;
        System.runAs(outsider) {
            try {
                KvellController.loadCenter(MONDAY, MONDAY, null, null);
            } catch (QueryException e) {
                loaded = false; // user mode: no access to Kvell's objects
            } catch (AuraHandledException e) {
                loaded = false; // no access to the history, whose time is read first: refused before any record
            }
        }
        Assert.isFalse(loaded, 'a user without Kvell Admin must not load Kvell records');
    }

    // ---------- messages to teachers (docs/protocol/messages.md) ----------

    /** A message to a teacher, saved as the admin. Ana (from the setup) has no email address. */
    private static Kvell_Message__c draft(Id teacherId, String channel) {
        return new Kvell_Message__c(
            Teacher__c = teacherId, Date__c = MONDAY, Status__c = 'Draft', Channel__c = channel, Kind__c = 'New',
            Subject__c = 'A change to your day on Monday, December 7', Body__c = 'Hi,\n\nThere\'s a change to your day.\n\nThank you,\nTest Center'
        );
    }

    /** A teacher with an (unreachable) email address. */
    private static Kvell_Teacher__c bea() {
        return new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Bea Example', Role__c = 'Assistant', Active__c = true, Email__c = 'bea@example.invalid');
    }

    /** What sendMessages refused with, as the admin sees it; null if it ran. */
    private static String sendRefusal(User u, List<Id> ids) {
        try {
            System.runAs(u) {
                KvellController.sendMessages(ids, null);
            }
        } catch (AuraHandledException e) {
            return e.getMessage();
        }
        return null;
    }

    // MSG-11
    @IsTest
    static void loadsEveryDraftAndTheLastMonthsSentAndFailedMessages() {
        User kvellAdmin = admin();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Map<String, List<SObject>> result;
        System.runAs(kvellAdmin) {
            Kvell_Message__c later = draft(ana.Id, 'Copy');
            later.Date__c = MONDAY.addDays(90); // a draft far beyond the dates asked for still loads
            Kvell_Message__c sent = draft(ana.Id, 'Copy');
            sent.Status__c = 'Sent';
            sent.Sent_At__c = Datetime.now().addDays(-2);
            Kvell_Message__c old = draft(ana.Id, 'Copy');
            old.Status__c = 'Sent';
            old.Sent_At__c = Datetime.now().addDays(-40);
            Kvell_Message__c discarded = draft(ana.Id, 'Copy');
            discarded.Status__c = 'Discarded';
            insert new List<Kvell_Message__c>{ draft(ana.Id, 'Copy'), later, sent, old, discarded };
            result = loaded(MONDAY, MONDAY);
        }
        Map<String, Integer> byStatus = new Map<String, Integer>();
        for (SObject m : result.get('messages')) {
            String status = (String) m.get('Status__c');
            byStatus.put(status, (byStatus.containsKey(status) ? byStatus.get(status) : 0) + 1);
        }
        Assert.areEqual(new Map<String, Integer>{ 'Draft' => 2, 'Sent' => 1 }, byStatus,
            'drafts whatever their date, sent in the last 30 days; not older ones, not discarded ones');
    }

    // ACCESS-36 MSG-31 TEACH-50
    @IsTest
    static void loadsKvellsEmailAddressWhoEditedAMessageAndASubstitute() {
        User kvellAdmin = admin();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Kvell_Center__c center = [SELECT Id FROM Kvell_Center__c LIMIT 1];
        Map<String, List<SObject>> result;
        System.runAs(kvellAdmin) {
            // Kvell Admin may type Kvell's address in Setup and change it (user mode).
            update as user new Kvell_Center__c(Id = center.Id, Kvell_Email__c = 'kvell@requests.example.invalid');
            insert as user new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Sam Example', Role__c = 'Substitute', Active__c = true);
            Kvell_Message__c edited = draft(ana.Id, 'Copy');
            edited.Edited__c = true;
            edited.Edited_By__c = kvellAdmin.Id;
            insert as user edited;
            result = loaded(MONDAY, MONDAY);
        }
        Assert.areEqual('kvell@requests.example.invalid', result.get('centers')[0].get('Kvell_Email__c'));
        Kvell_Message__c loaded = (Kvell_Message__c) result.get('messages')[0];
        Assert.areEqual(kvellAdmin.Id, loaded.Edited_By__c, 'who edited the text, so To send can name them');
        Assert.isNotNull(loaded.Edited_By__r, 'with their name read through the lookup');
        Set<String> roles = new Set<String>();
        for (SObject t : result.get('teachers')) roles.add((String) t.get('Role__c'));
        Assert.isTrue(roles.contains('Substitute'), 'a substitute is a role Salesforce keeps');
    }

    // MSG-12 MSG-14 R19
    @IsTest
    static void sendsAnEmailMessageAndMarksACopiedOneSentRecordingWhoAndWhen() {
        User kvellAdmin = admin();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Kvell_Teacher__c b = bea();
        Kvell_Message__c byEmail;
        Kvell_Message__c copied;
        System.runAs(kvellAdmin) {
            insert b;
            byEmail = draft(b.Id, 'Salesforce Email');
            copied = draft(ana.Id, 'Copy');
            insert new List<Kvell_Message__c>{ byEmail, copied };
        }
        String refused1 = sendRefusal(kvellAdmin, new List<Id>{ byEmail.Id, copied.Id });
        Assert.isNull(refused1, 'Refused: ' + refused1);
        Map<Id, Kvell_Message__c> now = new Map<Id, Kvell_Message__c>([
            SELECT Id, Status__c, Result__c, Sent_At__c, Sent_By__c FROM Kvell_Message__c
        ]);
        Assert.areEqual('Sent', now.get(copied.Id).Status__c, 'a copied message is marked sent once the admin says it went');
        Assert.areEqual(kvellAdmin.Id, now.get(copied.Id).Sent_By__c);
        Assert.isNotNull(now.get(copied.Id).Sent_At__c);
        // Salesforce never really sends from a test. If the org's email deliverability is off, the
        // send is refused, and the message must say so rather than claim it went.
        Kvell_Message__c emailed = now.get(byEmail.Id);
        Assert.isTrue(emailed.Status__c == 'Sent' || emailed.Result__c.startsWith('This email couldn\'t be sent: '),
            'sent by email, or failed saying why: ' + emailed.Status__c + ' ' + emailed.Result__c);
        Assert.areEqual(kvellAdmin.Id, emailed.Sent_By__c);
        Assert.isNotNull(emailed.Sent_At__c);
        // Sending again (another admin's Send a moment later, read once the first send's lock is let go)
        // sends nothing twice, changes nothing already sent, and says so.
        Datetime first = now.get(copied.Id).Sent_At__c;
        String refused2 = sendRefusal(kvellAdmin, new List<Id>{ copied.Id });
        Assert.areEqual('Nothing was sent: that message was already sent or set aside. Please reload the page.', refused2);
        Kvell_Message__c setAside = draft(ana.Id, 'Copy');
        setAside.Status__c = 'Discarded';
        System.runAs(kvellAdmin) {
            insert setAside;
        }
        Assert.areEqual('Nothing was sent: those messages were already sent or set aside. Please reload the page.',
            sendRefusal(kvellAdmin, new List<Id>{ copied.Id, setAside.Id }));
        Kvell_Message__c again = [SELECT Status__c, Sent_At__c FROM Kvell_Message__c WHERE Id = :copied.Id];
        Assert.areEqual('Sent', again.Status__c);
        Assert.areEqual(first, again.Sent_At__c, 'a message already sent is left as it was');
    }

    // MSG-9 MSG-14
    @IsTest
    static void aTeacherWithNoEmailAddressFailsInWordsAndNothingIsSent() {
        User kvellAdmin = admin();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Kvell_Message__c m;
        System.runAs(kvellAdmin) {
            m = draft(ana.Id, 'Salesforce Email');
            insert m;
        }
        String refused3 = sendRefusal(kvellAdmin, new List<Id>{ m.Id });
        Assert.isNull(refused3, 'Refused: ' + refused3);
        Kvell_Message__c now = [SELECT Status__c, Result__c FROM Kvell_Message__c WHERE Id = :m.Id];
        Assert.areEqual('Failed', now.Status__c);
        Assert.areEqual('This teacher has no email address.', now.Result__c);
        Assert.areEqual(0, Limits.getEmailInvocations(), 'no email was attempted');
    }

    // MSG-12: another admin's Send holding the messages past Salesforce's wait: said in Kvell's words, nothing sent.
    @IsTest
    static void aSendMeetingAnotherSendStillHoldingTheMessagesSendsNothingAndSaysSo() {
        User kvellAdmin = admin();
        Kvell_Teacher__c b = bea();
        Kvell_Message__c m;
        System.runAs(kvellAdmin) {
            insert b;
            m = draft(b.Id, 'Salesforce Email');
            insert m;
        }
        KvellController.rowsBusyInTest = true;
        Assert.areEqual('Nothing was sent: someone is sending that message right now. Please reload the page.', sendRefusal(kvellAdmin, new List<Id>{ m.Id }));
        Assert.areEqual('Draft', [SELECT Status__c FROM Kvell_Message__c WHERE Id = :m.Id].Status__c);
        Assert.areEqual(0, Limits.getEmailInvocations(), 'nothing was sent');
    }

    // HIST-29 MSG-12: an erasure holding the teacher past Salesforce's wait: said in Kvell's words, nothing sent.
    @IsTest
    static void aSendMeetingAnErasureStillHoldingTheTeacherSendsNothingAndSaysSo() {
        User kvellAdmin = admin();
        Kvell_Teacher__c b = bea();
        Kvell_Message__c m;
        System.runAs(kvellAdmin) {
            insert b;
            m = draft(b.Id, 'Salesforce Email');
            insert m;
        }
        KvellController.teachersBusyInTest = true;
        Assert.areEqual('Someone is changing that teacher right now. Please try again in a moment. Nothing was sent.', sendRefusal(kvellAdmin, new List<Id>{ m.Id }));
        Assert.areEqual('Draft', [SELECT Status__c FROM Kvell_Message__c WHERE Id = :m.Id].Status__c);
        Assert.areEqual(0, Limits.getEmailInvocations(), 'nothing was sent');
    }

    // MSG-13
    @IsTest
    static void theDailyEmailLimitFailsEachMessageInPlainWordsAndSendsNone() {
        User kvellAdmin = admin();
        Kvell_Teacher__c b = bea();
        Kvell_Message__c m;
        System.runAs(kvellAdmin) {
            insert b;
            m = draft(b.Id, 'Salesforce Email');
            insert m;
        }
        KvellController.dailyLimitReachedInTest = true;
        String refused4 = sendRefusal(kvellAdmin, new List<Id>{ m.Id });
        Assert.isNull(refused4, 'Refused: ' + refused4);
        Kvell_Message__c now = [SELECT Status__c, Result__c FROM Kvell_Message__c WHERE Id = :m.Id];
        Assert.areEqual('Failed', now.Status__c);
        Assert.isTrue(now.Result__c.startsWith('Nothing was sent: today\'s Salesforce email limit has been reached.'), now.Result__c);
        Assert.areEqual(0, Limits.getEmailInvocations(), 'nothing was sent');
    }

    // ACCESS-5 MSG-12
    @IsTest
    static void someoneWithoutKvellAdminCannotSendAndNoChoiceIsRefusedInWords() {
        User kvellAdmin = admin();
        User outsider = standardUser();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c LIMIT 1];
        Kvell_Message__c m;
        System.runAs(kvellAdmin) {
            m = draft(ana.Id, 'Copy');
            insert m;
        }
        Assert.areEqual('You don\'t have access to Kvell. Ask your Salesforce administrator for the Kvell Admin permission set.',
            sendRefusal(outsider, new List<Id>{ m.Id }));
        Assert.areEqual('Draft', [SELECT Status__c FROM Kvell_Message__c WHERE Id = :m.Id].Status__c, 'nothing changed');
        Assert.areEqual('Choose a message to send.', sendRefusal(kvellAdmin, new List<Id>()));
        Assert.areEqual('Choose a message to send.', sendRefusal(kvellAdmin, null));
    }

    // DATA-44
    @IsTest
    static void loadsTheDayATeacherIsInactiveFrom() {
        User kvellAdmin = admin();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c WHERE Name = 'Ana Example' LIMIT 1];
        ana.Inactive_From__c = MONDAY.addDays(90);
        Map<String, List<SObject>> result;
        System.runAs(kvellAdmin) {
            // Inside runAs: making the admin's permission set assignment is setup work, and a record
            // updated after it in the same context fails as mixed work when the test runs on its own.
            update ana;
            result = loaded(MONDAY, MONDAY.addDays(6));
        }
        Date read;
        for (SObject t : result.get('teachers')) if (t.Id == ana.Id) read = (Date) t.get('Inactive_From__c');
        Assert.areEqual(MONDAY.addDays(90), read, 'a teacher not returning for a new school year is read with the day they stop (D153)');
    }

    // DATA-68
    @IsTest
    static void loadsATeachersFirstDay() {
        User kvellAdmin = admin();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c WHERE Name = 'Ana Example' LIMIT 1];
        ana.First_Day__c = MONDAY.addDays(30);
        Map<String, List<SObject>> result;
        System.runAs(kvellAdmin) {
            update ana;
            result = loaded(MONDAY, MONDAY.addDays(6));
        }
        Date read;
        for (SObject t : result.get('teachers')) if (t.Id == ana.Id) read = (Date) t.get('First_Day__c');
        Assert.areEqual(MONDAY.addDays(30), read, 'a teacher who starts later is read with their first day');
    }
}
