/**
 * Tests for the Kvell file (docs/protocol/file.md): a location read in parts, and a file's records
 * brought in through the door. Every record is invented. The comment above each test names the
 * protocol statements it proves.
 */
@IsTest
private class KvellFileTest {
    private static final String FILE = 'file:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    private static String fresh() {
        return JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '');
    }

    private static Map<String, Object> send(Object location, String fileGroup, Map<String, Object> step) {
        return KvellController.applyChange(JSON.serialize(new Map<String, Object>{
            'label' => 'From a Kvell file', 'area' => 'Setup', 'action' => 'Added', 'group' => fileGroup, 'seen' => fresh(), 'location' => location, 'steps' => new List<Object>{ step }
        }));
    }

    private static Map<String, Object> begin(Object at, String name) {
        return send(at, FILE, new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Center__c', 'ref' => 'center', 'name' => name, 'fields' => new Map<String, Object>{
            'Name' => name, 'Open_Time__c' => '07:00:00.000Z', 'Close_Time__c' => '18:00:00.000Z', 'Open_Weekdays__c' => 'Monday;Tuesday', 'Time_Zone__c' => 'America/New_York'
        } });
    }

    private static Map<String, Object> fill(Object location, String o, List<Map<String, Object>> records) {
        return send(location, FILE, new Map<String, Object>{ 'op' => 'fill', 'o' => o, 'records' => records });
    }

    private static Map<String, Object> one(String ref, Map<String, Object> fields) {
        return new Map<String, Object>{ 'ref' => ref, 'name' => ref, 'fields' => fields };
    }

    private static String made(Map<String, Object> answer, String ref) {
        System.assertEquals(true, answer.get('ok'), String.valueOf(answer));
        return (String) String.valueOf(((Map<String, Object>) answer.get('ids')).get(ref));
    }

    private static User admin(Boolean allowed) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvfile', Email = 'kvell.file@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = 'Dana',
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.file.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            if (allowed) insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'].Id);
        }
        return u;
    }

    private static final List<String> LISTS = new List<String>{
        'centers', 'ageGroups', 'rooms', 'roomAgeGroups', 'teachers', 'requests', 'usualBlocks', 'absences', 'programs', 'programDays',
        'covers', 'specialDays', 'specialDayRooms', 'overrides', 'messages', 'messageTemplates', 'calendarEvents', 'dayChanges', 'meetings'
    };

    // FILE-1 FILE-3
    @IsTest
    private static void everyListOfOneLocationIsReadByAnAdminWithKvellAdminAlone() {
        Id maple = KvellTestLocations.add('Maple Example', 'America/New_York');
        Id birch = KvellTestLocations.add('Birch Example', 'America/New_York');
        KvellTestLocations.fill(maple);
        KvellTestLocations.fill(birch);
        System.runAs(admin(true)) {
            for (String kind : LISTS) {
                Map<String, Object> part = KvellFile.readPart(maple, kind, null);
                List<SObject> records = (List<SObject>) part.get('records');
                System.assertEquals(1, records.size(), kind);
                System.assertEquals(false, part.get('more'), kind);
                // Those after the last one read: none.
                System.assertEquals(0, ((List<SObject>) KvellFile.readPart(maple, kind, records[0].Id).get('records')).size(), kind);
            }
            send(maple, null, new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Teacher__c', 'ref' => 't', 'name' => 'x', 'fields' => new Map<String, Object>{ 'Name' => 'Bo Example', 'Role__c' => 'Lead' } });
            List<SObject> history = (List<SObject>) KvellFile.readPart(maple, 'changes', null).get('records');
            System.assertEquals(1, history.size());
            System.assertEquals(false, history[0].getPopulatedFieldsAsMap().containsKey('Records__c'), 'what a change touched stays here');
            System.assertEquals(0, ((List<SObject>) KvellFile.readPart(birch, 'changes', null).get('records')).size());
        }
    }

    // FILE-1
    @IsTest
    private static void aLongListIsReadInParts() {
        Id here = KvellTestLocations.here();
        List<Kvell_Age_Group__c> groups = new List<Kvell_Age_Group__c>();
        for (Integer i = 0; i < 201; i++) groups.add(new Kvell_Age_Group__c(Center__c = here, Name = 'Group ' + i, Children_Per_Teacher__c = 4));
        insert groups;
        Map<String, Object> first = KvellFile.readPart(here, 'ageGroups', null);
        List<SObject> records = (List<SObject>) first.get('records');
        System.assertEquals(200, records.size());
        System.assertEquals(true, first.get('more'));
        Map<String, Object> rest = KvellFile.readPart(here, 'ageGroups', records[199].Id);
        System.assertEquals(1, ((List<SObject>) rest.get('records')).size());
        System.assertEquals(false, rest.get('more'));
    }

    // FILE-3
    @IsTest
    private static void someoneWithoutKvellOrALocationTheyCanOpenReadsNothing() {
        Id here = KvellTestLocations.here();
        Id kept = KvellTestLocations.forPeopleChosen('Kept Example', 'America/New_York');
        System.runAs(admin(true)) {
            for (List<String> asked : new List<List<String>>{ new List<String>{ kept, 'teachers' }, new List<String>{ here, 'nothing' }, new List<String>{ null, 'teachers' } }) {
                try {
                    KvellFile.readPart(asked[0], asked[1], null);
                    System.assert(false, 'refused');
                } catch (AuraHandledException e) {
                    System.assertEquals('That location isn\'t available. Please reload the page.', e.getMessage());
                }
            }
        }
    }

    // FILE-3
    @IsTest
    private static void someoneWithoutKvellAdminIsRefusedInWords() {
        Id here = KvellTestLocations.here();
        System.runAs(admin(false)) {
            try {
                KvellFile.readPart(here, 'teachers', null);
                System.assert(false, 'refused');
            } catch (AuraHandledException e) {
                System.assert(e.getMessage() == KvellAnswers.NO_ACCESS || e.getMessage() == 'That location isn\'t available. Please reload the page.', e.getMessage());
            }
        }
    }

    // FILE-11 DATA-46
    @IsTest
    private static void anOlderFileWithABlockEveryTwoWeeksAndNoFirstDateOpensWithTheRepeatAsItWas() {
        System.runAs(admin(true)) {
            String location = made(begin(null, 'Older Example'), 'center');
            String teacher = made(fill(location, 'Kvell_Teacher__c', new List<Map<String, Object>>{ one('teachers-1', new Map<String, Object>{ 'Name' => 'Ana Example', 'Role__c' => 'Float', 'Active__c' => true }) }), 'teachers-1');
            String block = made(fill(location, 'Kvell_Usual_Block__c', new List<Map<String, Object>>{ one('usualBlocks-1', new Map<String, Object>{
                'Teacher__c' => teacher, 'Kind__c' => 'On Shift', 'Weekday__c' => 'Monday', 'Repeats__c' => 'Every 2 Weeks',
                'Start_Time__c' => '09:00:00.000Z', 'End_Time__c' => '12:00:00.000Z' }) }), 'usualBlocks-1');
            System.assertEquals('Every 2 Weeks', [SELECT Repeats__c FROM Kvell_Usual_Block__c WHERE Id = :block].Repeats__c);
        }
    }

    // FILE-5 FILE-8
    @IsTest
    private static void aFileIsBroughtInAndCanGoOn() {
        System.runAs(admin(true)) {
            String location = made(begin(null, 'New Example'), 'center');
            List<Map<String, Object>> teachers = new List<Map<String, Object>>();
            for (Integer i = 0; i < 200; i++) teachers.add(one('teachers-' + i, new Map<String, Object>{ 'Name' => 'Teacher ' + i, 'Role__c' => 'Lead', 'Active__c' => true }));
            Test.startTest();
            Map<String, Object> answer = fill(location, 'Kvell_Teacher__c', teachers);
            Test.stopTest();
            String teacher = made(answer, 'teachers-7');
            String room = made(fill(location, 'Kvell_Room__c', new List<Map<String, Object>>{ one('rooms-1', new Map<String, Object>{ 'Name' => 'Toddlers 1', 'Active__c' => true, 'Child_Count__c' => 8 }) }), 'rooms-1');
            // A cover, which nothing else makes but Assign cover (HIST-19), a sent message and a reason.
            made(fill(location, 'Kvell_Cover__c', new List<Map<String, Object>>{ one('covers-1', new Map<String, Object>{
                'Teacher__c' => teacher, 'Room__c' => room, 'Date__c' => '2026-12-07', 'Start_Time__c' => '09:00:00.000Z', 'End_Time__c' => '10:00:00.000Z' }) }), 'covers-1');
            made(fill(location, 'Kvell_Message__c', new List<Map<String, Object>>{ one('messages-1', new Map<String, Object>{
                'Teacher__c' => teacher, 'Date__c' => '2026-12-07', 'Body__c' => 'Hello', 'Status__c' => 'Sent', 'Channel__c' => 'Copy', 'Kind__c' => 'New', 'Sent_At__c' => '2026-12-07T10:00:00.000Z' }) }), 'messages-1');
            made(fill(location, 'Kvell_Absence__c', new List<Map<String, Object>>{ new Map<String, Object>{ 'ref' => 'absences-1', 'name' => 'An absence', 'fields' => new Map<String, Object>{
                'Teacher__c' => teacher, 'Date__c' => '2026-12-08', 'Reason__c' => 'Private reason' } } }), 'absences-1');
            System.assertEquals('Teacher 7', [SELECT Name FROM Kvell_Teacher__c WHERE Id = :teacher AND Center__c = :location].Name);
            System.assertEquals(Datetime.newInstanceGmt(2026, 12, 7, 10, 0, 0), [SELECT Sent_At__c FROM Kvell_Message__c].Sent_At__c);
            for (Kvell_Change__c c : [SELECT Records__c FROM Kvell_Change__c]) System.assertEquals(false, c.Records__c.contains('Private reason'));
            Map<String, Object> soFar = KvellFile.soFar(FILE, null);
            System.assertEquals(location, String.valueOf(soFar.get('location')));
            Map<String, Object> refs = (Map<String, Object>) soFar.get('refs');
            System.assertEquals(204, refs.size());
            System.assertEquals(teacher, refs.get('teachers-7'));
        }
    }

    // FILE-5 FILE-8
    @IsTest
    private static void whatALongFileMadeSoFarComesInPages() {
        System.runAs(admin(true)) {
            System.assertEquals(null, KvellFile.soFar(FILE, null));
            String location = made(begin(null, 'New Example'), 'center');
            for (Integer i = 1; i < 6; i++) {
                made(fill(location, 'Kvell_Age_Group__c', new List<Map<String, Object>>{ one('ageGroups-' + i, new Map<String, Object>{ 'Name' => 'Group ' + i, 'Children_Per_Teacher__c' => 4 }) }), 'ageGroups-' + i);
            }
            // Each page is a call of its own, with Salesforce's limits afresh.
            Test.startTest();
            Map<String, Object> refs = (Map<String, Object>) KvellFile.soFar(FILE, null).get('refs');
            System.assertEquals(5, refs.size());
            KvellFile.ENTRIES_AT_ONCE = 2;
            Map<String, Object> all = new Map<String, Object>();
            Object next;
            Integer pages = 0;
            do {
                Map<String, Object> page = KvellFile.soFar(FILE, (String) next);
                all.putAll((Map<String, Object>) page.get('refs'));
                next = page.get('next');
                pages++;
            } while (next != null && pages < 9);
            System.assertEquals(refs, all);
            System.assertEquals(4, pages, '6 entries, 2 at a time, and none left');
            System.assertEquals(null, KvellFile.soFar('another', null));
            System.assertEquals(null, KvellFile.soFar('file:another', null));
            Test.stopTest();
        }
    }

    // FILE-5
    @IsTest
    private static void aFileGoesOnlyIntoTheLocationItMadeUntouchedSince() {
        Id there = KvellTestLocations.here();
        List<Map<String, Object>> teacher = new List<Map<String, Object>>{ one('t', new Map<String, Object>{ 'Name' => 'Ana Example', 'Role__c' => 'Lead' }) };
        String refusal = 'This location has been changed since, so the file can\'t be added to it. Nothing was saved.';
        System.runAs(admin(true)) {
            System.assertEquals(refusal, fill(there, 'Kvell_Teacher__c', teacher).get('message'));
            String location = made(begin(there, 'New Example'), 'center');
            System.assertEquals(refusal, send(location, null, new Map<String, Object>{ 'op' => 'fill', 'o' => 'Kvell_Teacher__c', 'records' => teacher }).get('message'));
            System.assertEquals(false, fill(location, 'Kvell_Center__c', teacher).get('ok'));
            System.assertEquals(false, fill(location, 'Kvell_Teacher__c', new List<Map<String, Object>>()).get('ok'));
            made(fill(location, 'Kvell_Teacher__c', teacher), 't');
            // Opening one can't be undone.
            Id entry = [SELECT Id FROM Kvell_Change__c WHERE Center__c = :location ORDER BY CreatedDate DESC, Id DESC LIMIT 1].Id;
            Map<String, Object> undone = KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => entry, 'location' => location }));
            System.assertEquals('Opening a Kvell file can\'t be undone.', undone.get('message'));
            // Anything else done there, and nothing more of the file goes in, or is gone on with.
            send(location, null, new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Teacher__c', 'ref' => 'x', 'name' => 'x', 'fields' => new Map<String, Object>{ 'Name' => 'Bo Example', 'Role__c' => 'Lead' } });
            System.assertEquals(refusal, fill(location, 'Kvell_Teacher__c', teacher).get('message'));
            System.assertEquals(null, KvellFile.soFar(FILE, null));
        }
    }

    // FILE-5 HIST-21
    @IsTest
    private static void nothingOfAnotherLocationComesInAndARefusalNamesTheRecordAndSavesNothing() {
        Id there = KvellTestLocations.here();
        KvellTestLocations.fill(there);
        String elsewhere = KvellTestLocations.one('Kvell_Teacher__c', there);
        System.runAs(admin(true)) {
            String location = made(begin(there, 'New Example'), 'center');
            Map<String, Object> answer = fill(location, 'Kvell_Absence__c', new List<Map<String, Object>>{ one('a', new Map<String, Object>{ 'Teacher__c' => elsewhere, 'Date__c' => '2026-12-08' }) });
            System.assertEquals('That belongs to another location. Nothing was saved.', answer.get('message'));
            Map<String, Object> bad = fill(location, 'Kvell_Age_Group__c', new List<Map<String, Object>>{
                one('Fine', new Map<String, Object>{ 'Name' => 'Fine', 'Children_Per_Teacher__c' => 4 }), new Map<String, Object>{ 'ref' => 'x', 'name' => 'An age group', 'called' => 'Wrong', 'fields' => new Map<String, Object>{ 'Name' => 'Wrong', 'Children_Per_Teacher__c' => 0 } }
            });
            System.assertEquals(false, bad.get('ok'));
            System.assert(((String) bad.get('message')).startsWith('Wrong couldn\'t be brought in: '), String.valueOf(bad));
            System.assertEquals(0, [SELECT COUNT() FROM Kvell_Age_Group__c WHERE Center__c = :location]);
        }
    }

    private static Map<String, Object> remove(String location) {
        return send(location, null, new Map<String, Object>{ 'op' => 'removeLocation', 'o' => 'Kvell_Center__c', 'id' => location, 'name' => 'New Example' });
    }

    private static Boolean offered(String location) {
        for (Object l : (List<Object>) KvellController.loadCenter(Date.newInstance(2026, 12, 1), Date.newInstance(2026, 12, 31), location, null).get('locations')) {
            Map<String, Object> one = (Map<String, Object>) l;
            if (String.valueOf(one.get('id')) == location) return (Boolean) one.get('removable');
        }
        return null;
    }

    /** The file's own entry for records a test put there itself, as opening it would have written. */
    private static void arrived(User who, String location, String request) {
        System.runAs(who) {
            KvellDoor.log(location, '1 record from a Kvell file', 'Setup', 'Added', FILE,
                new List<Map<String, Object>>{ new Map<String, Object>{ 'o' => 'Kvell_Request__c', 'id' => request, 'op' => 'create', 'name' => 'x', 'from' => 'requests-1' } }, null);
        }
    }

    // FILE-10 ACCESS-48 DATA-41
    @IsTest
    private static void oneOpenedFromAFileIsRemovedWithAllOfItOverSeveralCalls() {
        Id there = KvellTestLocations.here();
        KvellTestLocations.fill(there);
        User dana = admin(true);
        String location;
        System.runAs(dana) {
            location = made(begin(there, 'New Example'), 'center');
        }
        KvellTestLocations.fill(location); // one of every kind, each naming others
        update new List<SObject>{ new Kvell_Program__c(Id = KvellTestLocations.one('Kvell_Program__c', location), Place__c = null, Room__c = KvellTestLocations.one('Kvell_Room__c', location)) };
        Kvell_Cover__c c = new Kvell_Cover__c(Id = KvellTestLocations.one('Kvell_Cover__c', location), Room__c = null, Program__c = KvellTestLocations.one('Kvell_Program__c', location));
        update c;
        // The file's last entry a second after its records (saved here as the test's own person, not
        // Dana): in their very second, someone else's save would count as since (HIST-3).
        Long second = Datetime.now().getTime() / 1000;
        while (Datetime.now().getTime() / 1000 == second) {
            continue;
        }
        arrived(dana, location, KvellTestLocations.one('Kvell_Request__c', location));
        System.runAs(dana) {
            KvellLocations.MOST_AT_ONCE = 8;
            // Each call is one of its own, with Salesforce's limits afresh.
            Test.startTest();
            Map<String, Object> first = remove(location);
            Test.stopTest();
            System.assertEquals(true, first.get('ok'), String.valueOf(first));
            System.assertEquals(true, first.get('more'));
            // Stopped part way, it can still go.
            Map<String, Object> last = remove(location);
            System.assertEquals(true, last.get('ok'), String.valueOf(last));
            System.assertEquals(false, last.get('more'));
        }
        System.assertEquals(0, [SELECT COUNT() FROM Kvell_Center__c WHERE Id = :location]);
        for (String o : KvellTestLocations.KINDS) System.assertEquals(1, Database.countQuery('SELECT COUNT() FROM ' + o), o + ' of the other location stays, alone');
    }

    // FILE-10
    @IsTest
    private static void oneOpenedBySomeoneElseIsKept() {
        Id there = KvellTestLocations.here();
        User dana = admin(true);
        String location;
        System.runAs(dana) {
            location = made(begin(there, 'New Example'), 'center');
            made(fill(location, 'Kvell_Teacher__c', new List<Map<String, Object>>{ one('t', new Map<String, Object>{ 'Name' => 'Ana Example', 'Role__c' => 'Lead' }) }), 't');
        }
        // Another admin, who can open it but didn't (here, the test's own person).
        System.assertEquals(1, [SELECT COUNT() FROM Kvell_Center__c WHERE Id = :location]);
        System.assertEquals(KvellLocations.IN_USE, remove(location).get('message'));
    }

    // FILE-10
    @IsTest
    private static void oneChangedSinceIsKept() {
        Id there = KvellTestLocations.here();
        User dana = admin(true);
        String location;
        System.runAs(dana) {
            location = made(begin(there, 'New Example'), 'center');
            made(fill(location, 'Kvell_Teacher__c', new List<Map<String, Object>>{ one('t', new Map<String, Object>{ 'Name' => 'Ana Example', 'Role__c' => 'Lead' }) }), 't');
        }
        System.runAs(dana) {
            System.assertEquals(true, offered(location));
            System.assertEquals(false, offered(there));
        }
        Test.startTest();
        System.runAs(dana) {
            // Nothing else passes for the file.
            System.assertEquals('That change couldn\'t be made. Nothing was saved.',
                send(location, FILE, new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Teacher__c', 'ref' => 'x', 'name' => 'x', 'fields' => new Map<String, Object>{ 'Name' => 'Bo Example', 'Role__c' => 'Lead' } }).get('message'));
        }
        System.runAs(dana) {
            send(location, null, new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Teacher__c', 'ref' => 'x', 'name' => 'x', 'fields' => new Map<String, Object>{ 'Name' => 'Bo Example', 'Role__c' => 'Lead' } });
            System.assertEquals(false, offered(location));
            System.assertEquals(KvellLocations.IN_USE, remove(location).get('message'));
        }
        Test.stopTest();
    }

    // FILE-10
    @IsTest
    private static void oneARequestCameInToIsKept() {
        Id there = KvellTestLocations.here();
        User dana = admin(true);
        String location;
        System.runAs(dana) {
            location = made(begin(there, 'New Example'), 'center');
        }
        Kvell_Request__c came = new Kvell_Request__c(Center__c = location, Source__c = 'Email', Status__c = 'New', Text__c = 'Out tomorrow');
        insert came;
        // It came in part way through opening: the file's last records are later than it.
        System.runAs(dana) {
            made(fill(location, 'Kvell_Teacher__c', new List<Map<String, Object>>{ one('t2', new Map<String, Object>{ 'Name' => 'Cy Example', 'Role__c' => 'Lead' }) }), 't2');
            System.assertEquals(KvellLocations.IN_USE, remove(location).get('message'));
        }
        delete came;
        System.runAs(dana) {
            System.assertEquals(true, KvellDoor.untouchedFromFile(location));
        }
    }

    // FILE-8 FILE-10
    @IsTest
    private static void oneChangedInSalesforcesOwnPagesIsKeptAndNotGoneOnWith() {
        Id there = KvellTestLocations.here();
        User dana = admin(true);
        System.runAs(dana) {
            String location = made(begin(there, 'New Example'), 'center');
            made(fill(location, 'Kvell_Teacher__c', new List<Map<String, Object>>{ one('t', new Map<String, Object>{ 'Name' => 'Ana Example', 'Role__c' => 'Lead' }) }), 't');
            System.assertEquals(true, KvellDoor.untouchedFromFile(location));
            System.assertNotEquals(null, KvellFile.soFar(FILE, null));
            // Opened an hour ago; what is there was saved just now, with nothing in the history to say so.
            for (Kvell_Change__c c : [SELECT Id FROM Kvell_Change__c WHERE Center__c = :location]) Test.setCreatedDate(c.Id, Datetime.now().addHours(-1));
            System.assertEquals(null, KvellFile.soFar(FILE, null));
            System.assertEquals(KvellLocations.IN_USE, remove(location).get('message'));
            System.assertEquals(1, [SELECT COUNT() FROM Kvell_Teacher__c WHERE Center__c = :location]);
        }
    }

    // FILE-10 HIST-3: Salesforce keeps a save's time to the whole second, so a save by someone else in the
    // second of the file's last entry counts as a change since; the admin's own (the file's records) doesn't.
    @IsTest
    private static void aSaveInTheSecondOfTheFilesLastEntryCountsUnlessItWasTheAdminsOwn() {
        User dana = admin(true); // before any Kvell record (MIXED_DML)
        Id there = KvellTestLocations.here();
        Kvell_Teacher__c t = new Kvell_Teacher__c(Center__c = there, Name = 'Ana Example', Role__c = 'Lead', Active__c = true);
        insert t;
        Datetime saved = [SELECT LastModifiedDate FROM Kvell_Teacher__c WHERE Id = :t.Id].LastModifiedDate;
        System.assertEquals(false, KvellLocations.changedSince(there, saved, new Set<String>()), 'the admin\'s own save in that second');
        Boolean seenByOther;
        System.runAs(dana) {
            seenByOther = KvellLocations.changedSince(there, saved, new Set<String>());
        }
        System.assertEquals(true, seenByOther, 'someone else\'s save in that second');
    }

    // FILE-10
    @IsTest
    private static void aChangeToAnyKindOfRecordCounts() {
        Id there = KvellTestLocations.here();
        Datetime before = Datetime.now().addHours(-1);
        Set<String> kinds = new Set<String>(KvellTestLocations.KINDS);
        kinds.add('Kvell_Center__c');
        kinds.add('Kvell_Daily_Count__c');
        KvellTestLocations.fill(there);
        insert new Kvell_Daily_Count__c(Room__c = KvellTestLocations.one('Kvell_Room__c', there), Date__c = KvellTestLocations.MONDAY, Count__c = 5);
        System.assertEquals(false, KvellLocations.changedSince(there, Datetime.now().addMinutes(1), new Set<String>()));
        System.assertEquals(false, KvellLocations.changedSince(there, before, kinds), 'every kind is here');
        Test.startTest();
        for (String kind : new List<String>{ 'Kvell_Center__c', 'Kvell_Teacher__c', 'Kvell_Room__c', 'Kvell_Cover__c' }) {
            Set<String> others = kinds.clone();
            others.remove(kind);
            System.assertEquals(true, KvellLocations.changedSince(there, before, others), kind);
        }
        Test.stopTest();
    }

    // FILE-21: the center's last ID number, read by an admin with Kvell Admin alone; 0 when none was made
    @IsTest
    private static void aKvellFileReadsTheCentersLastIdNumber() {
        Id maple = KvellTestLocations.add('Maple Example', 'America/New_York');
        User dana = admin(true);
        System.runAs(dana) {
            System.assertEquals(0, lastRead(maple), 'none made yet');
        }
        insert new Kvell_Id_Series__c(Name = 'Center', Key__c = 'center', Last__c = 12);
        System.runAs(dana) {
            System.assertEquals(12, lastRead(maple));
        }
    }

    private static Decimal lastRead(Id location) {
        Map<String, Object> part = KvellFile.readPart(location, 'idLast', null);
        System.assertEquals(false, part.get('more'));
        List<Map<String, Object>> records = (List<Map<String, Object>>) part.get('records');
        System.assertEquals(1, records.size());
        return (Decimal) records[0].get('Last__c');
    }
}
