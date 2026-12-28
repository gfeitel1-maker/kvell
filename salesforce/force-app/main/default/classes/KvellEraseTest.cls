/**
 * Tests for erasing a person's details on Salesforce (KvellErase; docs/protocol/history.md HIST-25 to HIST-31,
 * access.md ACCESS-52 and ACCESS-53, records.md DATA-67, file.md FILE-22), beyond the shared door cases
 * (KvellDoorCasesTest): what only Salesforce has (its limits, the support log, who made an entry and when, the
 * way in past the door) and the text taken out, case by case. Every name, address and number is invented.
 */
@IsTest
private class KvellEraseTest {
    private static final String FILE = 'file:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

    private static String fresh() {
        return JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '');
    }

    /** An admin with Kvell's permission set, and the overseers' too when `overseer` (made before any Kvell record; MIXED_DML). */
    private static User person(String firstName, Boolean overseer) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kver', Email = 'kvell.erase@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = firstName,
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.erase.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            List<String> sets = overseer ? new List<String>{ 'Kvell_Admin', 'Kvell_Overseer' } : new List<String>{ 'Kvell_Admin' };
            for (PermissionSet kvell : [SELECT Id FROM PermissionSet WHERE Name IN :sets]) {
                insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = kvell.Id);
            }
        }
        return u;
    }

    /** Ana Example, inactive, with nothing planned: ready to be erased. */
    private static Kvell_Teacher__c ana(Id center) {
        Kvell_Teacher__c t = new Kvell_Teacher__c(
            Center__c = center, Name = 'Ana Example', Role__c = 'Lead', Active__c = false, Email__c = 'ana@example.invalid',
            Mobile__c = '555-0142', Employee_Number__c = '41', Preferred_Channel__c = 'Copy'
        );
        insert t;
        return t;
    }

    private static Kvell_Change__c entry(Id center, String label, Id teacherId) {
        return new Kvell_Change__c(
            Center__c = center, Label__c = label, Area__c = 'Teachers', Action__c = 'Changed', Group__c = 'g-' + label.length(),
            Records__c = JSON.serialize(new List<Object>{ new Map<String, Object>{
                'o' => 'Kvell_Teacher__c', 'id' => teacherId, 'op' => 'update', 'name' => 'Ana Example',
                'before' => new Map<String, Object>{ 'Mobile__c' => '555-0142', 'Role__c' => 'Lead' },
                'after' => new Map<String, Object>{ 'Mobile__c' => '555-0199', 'Role__c' => 'Lead' }
            } })
        );
    }

    private static Map<String, Object> erase(Id center, Id teacherId, String name) {
        return KvellDoor.apply(JSON.serialize(new Map<String, Object>{ 'erase' => teacherId, 'name' => name, 'location' => center, 'seen' => fresh() }));
    }

    private static void nothingErased(Id teacherId) {
        Kvell_Teacher__c t = [SELECT Name, Email__c, Erased__c FROM Kvell_Teacher__c WHERE Id = :teacherId];
        Assert.areEqual('Ana Example', t.Name);
        Assert.areEqual('ana@example.invalid', t.Email__c);
        Assert.areEqual(false, t.Erased__c);
    }

    // HIST-31
    @IsTest
    static void tooMuchHistoryIsRefusedBeforeAnythingIsErased() {
        User overseer = person('Dana', true);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        insert new List<Kvell_Change__c>{ entry(center, 'Changed Ana Example', t.Id), entry(center, 'Changed Ana Example again', t.Id) };
        Test.startTest();
        KvellErase.MOST_REWRITTEN = 1; // two entries to rewrite
        System.runAs(overseer) {
            Assert.areEqual(KvellErase.TOO_MUCH, erase(center, t.Id, 'Ana Example').get('message'));
        }
        nothingErased(t.Id);
        KvellErase.MOST_REWRITTEN = 2000;
        KvellErase.MOST_ENTRIES = 1; // two entries to read
        System.runAs(overseer) {
            Assert.areEqual(KvellErase.TOO_MUCH, erase(center, t.Id, 'Ana Example').get('message'));
        }
        Test.stopTest();
        nothingErased(t.Id);
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Change__c WHERE Label__c LIKE 'Changed Ana Example%']);
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Change__c]);
    }

    // HIST-31
    @IsTest
    static void tooManyOtherRecordsAreRefusedBeforeAnythingIsErased() {
        User overseer = person('Dana', true);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        insert new Kvell_Absence__c(Teacher__c = t.Id, Date__c = Date.newInstance(2020, 1, 6), Reason__c = 'Flu');
        KvellErase.MOST_OTHERS = 0;
        Test.startTest();
        System.runAs(overseer) {
            Assert.areEqual(KvellErase.TOO_MUCH, erase(center, t.Id, 'Ana Example').get('message'));
        }
        Test.stopTest();
        nothingErased(t.Id);
        Assert.areEqual('Flu', [SELECT Reason__c FROM Kvell_Absence__c].Reason__c);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c]);
    }

    // ACCESS-52 ACCESS-53
    @IsTest
    static void eraseCalledDirectlyChecksTheOverseerFirst() {
        User admin = person('Jordan', false);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        System.runAs(admin) {
            try {
                KvellErase.erase(center, new Map<String, Object>{ 'erase' => t.Id, 'name' => 'Ana Example' }, Datetime.now().addMinutes(1), 'America/New_York');
                Assert.fail('refused');
            } catch (KvellDoor.RefusalException e) {
                Assert.areEqual('Only a Kvell overseer can erase a person\'s details. Nothing was erased.', e.getMessage());
            }
        }
        nothingErased(t.Id);
    }

    // ACCESS-53 FILE-22
    @IsTest
    static void keepingErasedIsOnlyForTeachersAFileHasJustMade() {
        User overseer = person('Dana', true);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        System.runAs(overseer) {
            try {
                KvellErase.keepErased(center, FILE, new Set<Id>{ t.Id });
                Assert.fail('refused');
            } catch (KvellDoor.RefusalException e) {
                Assert.areEqual('That change couldn\'t be made. Nothing was saved.', e.getMessage());
            }
        }
        nothingErased(t.Id);
    }

    // HIST-27 HIST-26 DATA-67
    @IsTest
    static void entriesKeepWhenAndByWhomTheyWereMade() {
        User overseer = person('Dana', true);
        User other = person('Jordan', false);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        insert new Kvell_Id_Series__c(Name = 'Center', Key__c = 'center', Last__c = 3);
        Kvell_Change__c kept = entry(center, 'Changed Ana Example', t.Id);
        System.runAs(other) {
            insert kept;
        }
        Datetime longAgo = Datetime.newInstanceGmt(2020, 1, 6, 12, 0, 0);
        Test.setCreatedDate(kept.Id, longAgo);
        Test.startTest();
        Map<String, Object> answer;
        System.runAs(overseer) {
            answer = erase(center, t.Id, 'Ana Example');
        }
        Test.stopTest();
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        Assert.areEqual('Erased a person\'s details.', answer.get('said'));
        Kvell_Change__c now = [SELECT Label__c, Area__c, Action__c, Group__c, Records__c, CreatedDate, CreatedById FROM Kvell_Change__c WHERE Id = :kept.Id];
        Assert.areEqual('Changed Former teacher', now.Label__c);
        Assert.areEqual(longAgo, now.CreatedDate);
        Assert.areEqual(other.Id, now.CreatedById);
        Assert.areEqual('Teachers', now.Area__c);
        Assert.areEqual('Changed', now.Action__c);
        Assert.areEqual(kept.Group__c, now.Group__c);
        Map<String, Object> record = (Map<String, Object>) ((List<Object>) JSON.deserializeUntyped(now.Records__c))[0];
        Assert.areEqual('Former teacher', record.get('name'));
        Assert.areEqual(null, ((Map<String, Object>) record.get('before')).get('Mobile__c'));
        Assert.areEqual(null, ((Map<String, Object>) record.get('after')).get('Mobile__c'));
        Assert.areEqual('Lead', ((Map<String, Object>) record.get('after')).get('Role__c'));
        Assert.isFalse(now.Records__c.contains('555-01'), now.Records__c);
        // The new entry names no one.
        Kvell_Change__c erased = [SELECT Label__c, Area__c, Action__c, Group__c, Records__c FROM Kvell_Change__c WHERE Id != :kept.Id];
        Assert.areEqual('Erased a person\'s details', erased.Label__c);
        Assert.areEqual('Teachers', erased.Area__c);
        Assert.areEqual('Removed', erased.Action__c);
        Assert.areEqual('erase', erased.Group__c);
        List<Object> records = (List<Object>) JSON.deserializeUntyped(erased.Records__c);
        Assert.areEqual(1, records.size());
        Map<String, Object> only = (Map<String, Object>) records[0];
        Assert.areEqual('erase', only.get('op'));
        Assert.areEqual('Former teacher', only.get('name'));
        Assert.areEqual(String.valueOf(t.Id), only.get('id'));
        // DATA-67: the center's last number is left as it was; a typed number is not raised to.
        Assert.areEqual(3, [SELECT Last__c FROM Kvell_Id_Series__c].Last__c.intValue());
        Kvell_Teacher__c gone = [SELECT Name, Email__c, Mobile__c, Employee_Number__c, Preferred_Channel__c, Active__c, Erased__c FROM Kvell_Teacher__c WHERE Id = :t.Id];
        Assert.areEqual('Former teacher', gone.Name);
        Assert.areEqual(null, gone.Email__c);
        Assert.areEqual(null, gone.Mobile__c);
        Assert.areEqual(null, gone.Employee_Number__c);
        Assert.areEqual(null, gone.Preferred_Channel__c);
        Assert.areEqual(false, gone.Active__c);
        Assert.areEqual(true, gone.Erased__c);
    }

    // HIST-27 ACCESS-53
    @IsTest
    static void theSupportLogIsCleanedOfWhatNamesThePerson() {
        User overseer = person('Dana', true);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        Kvell_Support_Log__c named = new Kvell_Support_Log__c(Code__c = 'K1A-2BC', Where__c = 'Changed Ana Example', Detail__c = 'System.DmlException at line 4');
        Kvell_Support_Log__c mail = new Kvell_Support_Log__c(Code__c = 'K1A-2BD', Where__c = 'Suspicious mail', Detail__c = 'Suspicious mail to a location\'s Kvell address from a sender who is not its admin: ana@example.invalid');
        Kvell_Support_Log__c other = new Kvell_Support_Log__c(Code__c = 'K1A-2BE', Where__c = 'Changed Cara Float', Detail__c = 'Ana Example is not here');
        insert new List<Kvell_Support_Log__c>{ named, mail, other };
        Test.startTest();
        Map<String, Object> answer;
        System.runAs(overseer) {
            answer = erase(center, t.Id, 'Ana Example');
        }
        Test.stopTest();
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        Assert.areEqual('Changed Former teacher', [SELECT Where__c FROM Kvell_Support_Log__c WHERE Id = :named.Id].Where__c);
        Assert.areEqual('System.DmlException at line 4', [SELECT Detail__c FROM Kvell_Support_Log__c WHERE Id = :named.Id].Detail__c);
        Assert.isTrue([SELECT Detail__c FROM Kvell_Support_Log__c WHERE Id = :mail.Id].Detail__c.endsWith('admin: (removed)'));
        // A line whose place names someone else is not looked through: only lines that name the person are hers.
        Assert.areEqual('Changed Cara Float', [SELECT Where__c FROM Kvell_Support_Log__c WHERE Id = :other.Id].Where__c);
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Support_Log__c]);
    }

    // FILE-22 DATA-67
    @IsTest
    static void aFileHoldingAnErasedPersonOpensForAnyAdminAndKeepsThemErased() {
        User admin = person('Jordan', false);
        Map<String, Object> answer;
        List<Map<String, Object>> teachers = new List<Map<String, Object>>{
            new Map<String, Object>{ 'ref' => 'teachers-1', 'name' => 'Former teacher', 'fields' => new Map<String, Object>{ 'Name' => 'Former teacher', 'Role__c' => 'Lead', 'Active__c' => false, 'Erased__c' => true } },
            new Map<String, Object>{ 'ref' => 'teachers-2', 'name' => 'Cara Float', 'fields' => new Map<String, Object>{ 'Name' => 'Cara Float', 'Role__c' => 'Float', 'Active__c' => true, 'Erased__c' => false } }
        };
        Test.startTest();
        System.runAs(admin) {
            Map<String, Object> begun = opened(null, 'New Example');
            answer = filled(((Map<String, Object>) begun.get('ids')).get('center'), teachers);
        }
        Test.stopTest();
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        Map<String, Object> ids = (Map<String, Object>) answer.get('ids');
        Kvell_Teacher__c former = [SELECT Name, Employee_Number__c, Erased__c FROM Kvell_Teacher__c WHERE Id = :String.valueOf(ids.get('teachers-1'))];
        Assert.areEqual('Former teacher', former.Name);
        Assert.areEqual(null, former.Employee_Number__c);
        Assert.areEqual(true, former.Erased__c);
        Kvell_Teacher__c cara = [SELECT Employee_Number__c, Erased__c FROM Kvell_Teacher__c WHERE Id = :String.valueOf(ids.get('teachers-2'))];
        Assert.areNotEqual(null, cara.Employee_Number__c);
        Assert.areEqual(false, cara.Erased__c);
    }

    private static Map<String, Object> opened(Object at, String name) {
        Map<String, Object> answer = KvellController.applyChange(JSON.serialize(new Map<String, Object>{
            'label' => 'From a Kvell file', 'area' => 'Setup', 'action' => 'Added', 'group' => FILE, 'seen' => fresh(), 'location' => at,
            'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Center__c', 'ref' => 'center', 'name' => name, 'fields' => new Map<String, Object>{
                'Name' => name, 'Open_Time__c' => '07:00:00.000Z', 'Close_Time__c' => '18:00:00.000Z', 'Open_Weekdays__c' => 'Monday;Tuesday', 'Time_Zone__c' => 'America/New_York'
            } } }
        }));
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        return answer;
    }

    private static Map<String, Object> filled(Object location, List<Map<String, Object>> records) {
        return KvellController.applyChange(JSON.serialize(new Map<String, Object>{
            'label' => 'From a Kvell file', 'area' => 'Setup', 'action' => 'Added', 'group' => FILE, 'seen' => fresh(), 'location' => location,
            'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'fill', 'o' => 'Kvell_Teacher__c', 'records' => records } }
        }));
    }

    /** `text` as an erasure of a person named `name`, with `mail` and `mobile`, at a location with no other names, leaves it. */
    private static String takeOut(String text, String name, String mail, String mobile) {
        return KvellErase.takeOut(
            text, new List<String>{ name }, new List<String>(),
            mail == null ? new List<String>() : new List<String>{ mail }, mobile == null ? new List<String>() : new List<String>{ mobile }
        );
    }

    // HIST-30
    @IsTest
    static void theNameIsTakenOutWholeAndOnlyWhole() {
        String name = 'Ana Example';
        Assert.areEqual('Former teacher is out', takeOut('Ana Example is out', name, null, null));
        Assert.areEqual('Former teacher too', takeOut('ana \t EXAMPLE too', name, null, null));
        Assert.areEqual('Ana Examples stay, Mana Example stays, (Former teacher), Former teacher\'s.',
            takeOut('Ana Examples stay, Mana Example stays, (Ana Example), ANA EXAMPLE\'s.', name, null, null));
        Assert.areEqual('Ana will return', takeOut('Ana will return', name, null, null));
        Assert.areEqual('Ana stays', takeOut('Ana stays', 'Ana', null, null)); // one word: never looked for
        Assert.areEqual('Ana2 Example stays', takeOut('Ana2 Example stays', name, null, null));
        Assert.areEqual('Zo\u00EB Former teacher', takeOut('Zo\u00EB Ana Example', name, null, null));
        Assert.areEqual('Zo\u00EBAna Example', takeOut('Zo\u00EBAna Example', name, null, null));
        Assert.areEqual('O.K. Former teacher', takeOut('O.K. A.B Example', 'A.B Example', null, null)); // dots are the name's own
        Assert.areEqual(null, takeOut(null, name, 'a@b.invalid', '5550142'));
        Assert.areEqual('', takeOut('', name, 'a@b.invalid', '5550142'));
        // The same name as another's here is never looked for.
        Assert.areEqual('Ana Example stays', KvellErase.takeOut('Ana Example stays', new List<String>{ name }, new List<String>{ 'ana  example' }, new List<String>(), new List<String>()));
    }

    // HIST-30
    @IsTest
    static void anApostropheOrAHyphenJoinedToTheNameMakesAnotherName() {
        String name = 'Ana Example';
        Assert.areEqual('Former teacher\'s, \'Former teacher\', Former teacher\', Former teacher\u2019s',
            takeOut('Ana Example\'s, \'Ana Example\', Ana Example\', ANA EXAMPLE\u2019s', name, null, null));
        Assert.areEqual('O\'Ana Example, Ana Example\'son, Ana Example-Lee, Mary-Ana Example, Ana Example\'s-x',
            takeOut('O\'Ana Example, Ana Example\'son, Ana Example-Lee, Mary-Ana Example, Ana Example\'s-x', name, null, null));
        // Straight and curly apostrophes count alike, in the name and in the text.
        Assert.areEqual('Former teacher, Former teacher, Former teacher', takeOut('Kim O\'Neil, Kim O\u2019Neil, kim o\u2018NEIL', 'Kim O\u2019Neil', null, null));
        // A letter made of two characters (an accent typed after it) is a mark: it joins, and nothing is normalized.
        Assert.areEqual('Ana Example\u0301', takeOut('Ana Example\u0301', name, null, null));
    }

    // HIST-30 HIST-33 (fault 7)
    @IsTest
    static void aNameAtTheStartOfALineOrAcrossOneIsFound() {
        String name = 'Kim Sample';
        Assert.areEqual('Hi\nFormer teacher\nbye', takeOut('Hi\nKim Sample\nbye', name, null, null));
        Assert.areEqual('Former teacher\nis out', takeOut('Kim Sample\nis out', name, null, null));
        Assert.areEqual('Call\nFormer teacher', takeOut('Call\nKim Sample', name, null, null));
        Assert.areEqual('Former teacher is out', takeOut('Kim\nSample is out', name, null, null));
        Assert.areEqual('Former teacher\r\n', takeOut('KIM \r\n\tsample\r\n', name, null, null));
    }

    // HIST-30
    @IsTest
    static void aLongerNameHoldingTheirsIsLeftWhole() {
        List<String> theirs = new List<String>{ 'Kim Sample Jones', 'Kim Sample Room' };
        Assert.areEqual('Kim Sample Jones, Kim Sample Room and Former teacher',
            KvellErase.takeOut('Kim Sample Jones, Kim Sample Room and Kim Sample', new List<String>{ 'Kim Sample' }, theirs, new List<String>(), new List<String>()));
    }

    // HIST-32
    @IsTest
    static void anAddressAndAMobileWrittenWholeAreRemoved() {
        String name = 'Ana Example';
        String mail = 'ana@example.invalid';
        Assert.areEqual('Write to (removed) now', takeOut('Write to ANA@example.invalid now', name, mail, null));
        Assert.areEqual('Write to xana@example.invalid', takeOut('Write to xana@example.invalid', name, mail, null));
        Assert.areEqual('From: (removed).', takeOut('From: ana@example.invalid.', name, mail, null));
        Assert.areEqual('ana@example.invalid.au', takeOut('ana@example.invalid.au', name, mail, null));
        Assert.areEqual('Call (removed) today', takeOut('Call 555-0142 today', name, null, '555-0142'));
        Assert.areEqual('Call 1555-0142 today', takeOut('Call 1555-0142 today', name, null, '555-0142'));
        Assert.areEqual('Call 15550142 today', takeOut('Call 15550142 today', name, null, '5550142'));
        Assert.areEqual('Call (removed), Former teacher', takeOut('Call 555-0142, Ana Example', name, mail, ' 555-0142 '));
        Assert.areEqual('a+b (removed)', takeOut('a+b c.d+e@example.invalid', name, 'c.d+e@example.invalid', null));
        // A mobile of fewer than 7 digits is never looked for.
        Assert.areEqual('Room 12 at 12:00', takeOut('Room 12 at 12:00', name, null, '12'));
    }

    // HIST-26 HIST-32
    @IsTest
    static void aSendersWholeAddressIsTheOneInsideBrackets() {
        Assert.areEqual('an@example.com', KvellErase.senderAddress('Kim S <AN@Example.com>'));
        Assert.areEqual('an@example.com', KvellErase.senderAddress(' an@example.com '));
        Assert.areEqual('', KvellErase.senderAddress(null));
    }

    // HIST-30 HIST-33 (fault 7)
    @IsTest
    static void aNameAcrossALineIsTakenOutOfRecordsAndTheHistory() {
        User overseer = person('Dana', true);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        Kvell_Teacher__c cara = new Kvell_Teacher__c(Center__c = center, Name = 'Cara Float', Role__c = 'Float', Active__c = true);
        insert cara;
        Kvell_Message__c m = new Kvell_Message__c(
            Teacher__c = cara.Id, Date__c = Date.newInstance(2020, 1, 6), Status__c = 'Sent', Channel__c = 'Copy',
            Subject__c = 'Ana\nExample is out', Body__c = 'Hi\nAna Example\nbye', Kvell_Text__c = 'Ana Example\nis out\nCall Ana Example'
        );
        insert m;
        Kvell_Change__c wrote = new Kvell_Change__c(
            Center__c = center, Label__c = 'Wrote a message to Cara Float', Area__c = 'Messages', Action__c = 'Added', Group__c = 'g-m',
            Records__c = JSON.serialize(new List<Object>{ new Map<String, Object>{
                'o' => 'Kvell_Message__c', 'id' => m.Id, 'op' => 'create', 'name' => 'A message to Cara Float', 'before' => null,
                'after' => new Map<String, Object>{ 'Teacher__c' => cara.Id, 'Subject__c' => 'Ana\nExample is out', 'Body__c' => 'Hi\nAna Example\nbye' }
            } })
        );
        insert wrote;
        Test.startTest();
        Map<String, Object> answer;
        System.runAs(overseer) {
            answer = erase(center, t.Id, 'Ana Example');
        }
        Test.stopTest();
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        Kvell_Message__c now = [SELECT Subject__c, Body__c, Kvell_Text__c, Status__c, Teacher__c FROM Kvell_Message__c WHERE Id = :m.Id];
        Assert.areEqual('Former teacher is out', now.Subject__c);
        Assert.areEqual('Hi\nFormer teacher\nbye', now.Body__c);
        Assert.areEqual('Former teacher\nis out\nCall Former teacher', now.Kvell_Text__c);
        Assert.areEqual('Sent', now.Status__c); // another teacher's message: only the name in it changes
        Assert.areEqual(cara.Id, now.Teacher__c);
        Kvell_Change__c kept = [SELECT Label__c, Records__c FROM Kvell_Change__c WHERE Id = :wrote.Id];
        Assert.areEqual('Wrote a message to Cara Float', kept.Label__c);
        Map<String, Object> after = (Map<String, Object>) ((Map<String, Object>) ((List<Object>) JSON.deserializeUntyped(kept.Records__c))[0]).get('after');
        Assert.areEqual('Hi\nFormer teacher\nbye', after.get('Body__c'));
        Assert.areEqual('Former teacher is out', after.get('Subject__c'));
        Assert.areEqual(String.valueOf(cara.Id), after.get('Teacher__c'));
        Assert.isFalse(kept.Records__c.containsIgnoreCase('Ana Example') || kept.Records__c.contains('Ana\\nExample'), kept.Records__c);
    }

    // HIST-25 (the row locked, then checked again just before the first write)
    @IsTest
    static void whatIsPlannedIsCheckedAgainBeforeAnythingIsWritten() {
        User overseer = person('Dana', true);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        Date today = Date.today();
        // As if added between the first check and the writes by a change that took no lock: the second check finds it.
        insert new Kvell_Request__c(Center__c = center, Teacher__c = t.Id, Source__c = 'Paste', Status__c = 'New', Text__c = 'Out next week', Start_Date__c = today.addDays(7));
        System.runAs(overseer) {
            try {
                KvellErase.nothingPlanned(t, today);
                Assert.fail('refused');
            } catch (KvellDoor.RefusalException e) {
                Assert.areEqual('Ana Example still has an open time-off request. Take those off first. Nothing was erased.', e.getMessage());
            }
        }
        nothingErased(t.Id);
    }

    // DATA-67 HIST-29 (a field's name in any letter case)
    @IsTest
    static void aFieldNamedInAnyLetterCaseCantReachAnErasedPerson() {
        User admin = person('Jordan', false);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c gone = new Kvell_Teacher__c(Center__c = center, Name = 'Former teacher', Role__c = 'Lead', Active__c = false, Erased__c = true);
        Kvell_Teacher__c cara = new Kvell_Teacher__c(Center__c = center, Name = 'Cara Float', Role__c = 'Float', Active__c = true);
        insert new List<Kvell_Teacher__c>{ gone, cara };
        Kvell_Absence__c past = new Kvell_Absence__c(Teacher__c = gone.Id, Date__c = Date.newInstance(2020, 1, 6));
        insert past;
        Map<String, Object> added;
        Map<String, Object> changed;
        Map<String, Object> marked;
        Test.startTest();
        System.runAs(admin) {
            added = KvellDoor.apply(JSON.serialize(new Map<String, Object>{
                'label' => 'Added an absence', 'area' => 'Absences', 'action' => 'Added', 'seen' => fresh(), 'location' => center,
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Absence__c', 'ref' => 'a', 'name' => 'An absence',
                    'fields' => new Map<String, Object>{ 'teacher__c' => gone.Id, 'Date__c' => '2020-01-07' } } }
            }));
            changed = KvellDoor.apply(JSON.serialize(new Map<String, Object>{
                'label' => 'Changed an absence', 'area' => 'Absences', 'action' => 'Changed', 'seen' => fresh(), 'location' => center,
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Absence__c', 'id' => past.Id, 'name' => 'An absence',
                    'fields' => new Map<String, Object>{ 'reason__c' => 'Ana Example was ill' } } }
            }));
            marked = KvellDoor.apply(JSON.serialize(new Map<String, Object>{
                'label' => 'Changed Cara Float', 'area' => 'Teachers', 'action' => 'Changed', 'seen' => fresh(), 'location' => center,
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Teacher__c', 'id' => cara.Id, 'name' => 'Cara Float',
                    'fields' => new Map<String, Object>{ 'erased__c' => true } } }
            }));
        }
        Test.stopTest();
        String forErased = 'That is for a person whose details were erased, so nothing can be changed for them. Nothing was saved.';
        Assert.areEqual(forErased, added.get('message'), String.valueOf(added));
        Assert.areEqual(forErased, changed.get('message'), String.valueOf(changed));
        Assert.areEqual('That can\'t be set here. Nothing was saved.', marked.get('message'), String.valueOf(marked));
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Absence__c]);
        Assert.areEqual(null, [SELECT Reason__c FROM Kvell_Absence__c].Reason__c);
        Assert.areEqual(false, [SELECT Erased__c FROM Kvell_Teacher__c WHERE Id = :cara.Id].Erased__c);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c]);
    }

    // HIST-31 (the second read of the history leaves too few queries for more than this)
    @IsTest
    static void whatFollowsTheHistorysSecondReadFitsInTheQueriesKeptForIt() {
        User overseer = person('Dana', true);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        // The most there can be: her name in the location's own contact, so it is saved, its share for every admin gone, and within a room's longer name, so the answer says the center's word.
        update new Kvell_Center__c(Id = center, Center_Contact__c = 'Ana Example', Words__c = JSON.serialize(new Map<String, String>{ 'room' => 'studio' }));
        insert new Kvell_Room__c(Center__c = center, Name = 'Ana Example Hall', Active__c = true, Child_Count__c = 8);
        delete [SELECT Id FROM Kvell_Center__Share WHERE ParentId = :center AND RowCause = 'Every_Kvell_Admin__c'];
        Map<String, Object> answer;
        Integer after;
        System.runAs(overseer) {
            answer = erase(center, t.Id, 'Ana Example');
            after = Limits.getQueries() - KvellErase.queriesRead;
        }
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        Assert.isTrue(((String) answer.get('said')).contains('the studio Ana Example Hall'), String.valueOf(answer));
        Assert.isTrue(KvellErase.queriesRead > 0 && after <= KvellErase.QUERIES_AFTER, after + ' queries after it');
    }

    // HIST-31 HIST-33 (a large history: what one erasure took is logged for the dry run)
    @IsTest
    static void aLargeHistoryIsReadInBatchesWithinTheLimits() {
        User overseer = person('Dana', true);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        // 150 entries of about 100 KB of text each that name no one (the quick look passes over them unread), in the same
        // second, so the batches also start inside one second; then three that name her.
        String big = JSON.serialize(new List<Object>{ new Map<String, Object>{
            'o' => 'Kvell_Override__c', 'id' => 'a0X000000000001AAA', 'op' => 'create', 'name' => 'A note', 'before' => null,
            'after' => new Map<String, Object>{ 'Note__c' => 'Room note at 9:00. '.repeat(5200) }
        } });
        for (Integer chunk = 0; chunk < 15; chunk++) {
            List<Kvell_Change__c> rows = new List<Kvell_Change__c>();
            for (Integer i = 0; i < 10; i++) {
                rows.add(new Kvell_Change__c(Center__c = center, Label__c = 'Noted a room', Area__c = 'Rooms', Action__c = 'Added', Group__c = 'g-big', Records__c = big));
            }
            insert rows;
        }
        insert new List<Kvell_Change__c>{ entry(center, 'Changed Ana Example', t.Id), entry(center, 'Changed Ana Example again', t.Id), entry(center, 'Changed Ana Example once more', t.Id) };
        big = null; // the test's own copy, let go before the erasure is measured
        Test.startTest();
        Map<String, Object> answer;
        System.runAs(overseer) {
            answer = erase(center, t.Id, 'Ana Example');
        }
        String used = 'queries ' + Limits.getQueries() + ' of ' + Limits.getLimitQueries() + ', rows read ' + Limits.getQueryRows()
            + ', saves ' + Limits.getDmlStatements() + ', CPU ' + Limits.getCpuTime() + ' ms of ' + Limits.getLimitCpuTime()
            + ', most heap ' + KvellErase.mostHeap + ' of ' + Limits.getLimitHeapSize() + ' bytes';
        Test.stopTest();
        System.debug(LoggingLevel.WARN, 'KvellErase, one erasure of 153 entries (150 of about 100 KB): ' + used);
        Assert.areEqual(true, answer.get('ok'), used + ' ' + answer);
        Assert.isTrue(KvellErase.mostHeap < Limits.getLimitHeapSize(), used);
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Change__c WHERE Label__c LIKE 'Changed Former teacher%'], used);
        Assert.areEqual(150, [SELECT COUNT() FROM Kvell_Change__c WHERE Label__c = 'Noted a room' AND Group__c = 'g-big'], used);
        Assert.areEqual('Former teacher', [SELECT Name FROM Kvell_Teacher__c WHERE Id = :t.Id].Name);
    }

    // HIST-33
    @IsTest
    static void theQuickLookNeedsAPieceOfEveryWord() {
        Assert.areEqual(new List<String>{ 'kim', 'ross' }, KvellErase.piecesOf('Kim Ross'));
        Assert.areEqual(new List<String>{ 'o', 'neil', 'jo' }, KvellErase.piecesOf('O\u2019Neil Jo'));
        Assert.areEqual(new List<String>{ 'kim', 'example', 'com' }, KvellErase.piecesOf('KIM@example.com'));
        Assert.areEqual(new List<String>{ '555', '0142' }, KvellErase.piecesOf('555-0142'));
        // Found however the text writes it: across a line, in other letter case, with a long s.
        Assert.areEqual('Hi\nFormer teacher', takeOut('Hi\nKIM\nross', 'Kim Ross', null, null));
        Assert.areEqual('Former teacher', takeOut('Kim Ro\u017F\u017F', 'Kim Ross', null, null));
        Assert.areEqual('Kim Rossi and Kimi Ross stay', takeOut('Kim Rossi and Kimi Ross stay', 'Kim Ross', null, null));
        // In a text with a letter longer in small letters; for a name of letters that fold oddly; the second of two starts; and quotes of either kind.
        Assert.areEqual('Ask \u0130zzet and Former teacher', takeOut('Ask \u0130zzet and Kim Ross', 'Kim Ross', null, null));
        Assert.areEqual('Former teacher came', takeOut('\u039D\u0399\u039A\u039F\u03A3 \u03A1\u0391\u039B came', '\u039D\u03B9\u03BA\u03BF\u03C2 \u03A1\u03B1\u03BB', null, null));
        Assert.areEqual('Kim Former teacher', takeOut('Kim Kim Ross', 'Kim Ross', null, null));
        Assert.areEqual('Former teacher, Former teacher', takeOut('O\u2019NEIL JO, o\'neil  jo', 'O\'Neil Jo', null, null));
        // HIST-34: a mobile written another way is told by its digits alone.
        Assert.isTrue(KvellErase.writtenAnotherWay('call 1 555 0142', new List<String>{ '5550142' }));
        Assert.isFalse(KvellErase.writtenAnotherWay('call 555 0143 at 9', new List<String>{ '5550142' }));
        Assert.isFalse(KvellErase.writtenAnotherWay('call 2410555', new List<String>{ '5550142' }), 'every digit, in another order');
        Assert.isFalse(KvellErase.writtenAnotherWay(null, new List<String>{ '5550142' }));
    }

    // HIST-27 (a field sent in another letter case)
    @IsTest
    static void aFieldInAnyLetterCaseIsKeptUnderItsOwnNameAndErased() {
        User overseer = person('Dana', true);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        Kvell_Absence__c past = new Kvell_Absence__c(Teacher__c = t.Id, Date__c = Date.newInstance(2020, 1, 6));
        insert past;
        // An entry saved before the door kept Salesforce's own spelling.
        Kvell_Change__c old = new Kvell_Change__c(
            Center__c = center, Label__c = 'Changed an absence', Area__c = 'Absences', Action__c = 'Changed', Group__c = 'g-old',
            Records__c = JSON.serialize(new List<Object>{ new Map<String, Object>{
                'o' => 'Kvell_Absence__c', 'id' => past.Id, 'op' => 'update', 'name' => 'An absence',
                'before' => new Map<String, Object>{ 'reason__c' => null }, 'after' => new Map<String, Object>{ 'reason__c' => 'Surgery' }
            } })
        );
        insert old;
        Map<String, Object> changed;
        Map<String, Object> answer;
        Test.startTest();
        System.runAs(overseer) {
            changed = KvellDoor.apply(JSON.serialize(new Map<String, Object>{
                'label' => 'Changed an absence again', 'area' => 'Absences', 'action' => 'Changed', 'seen' => fresh(), 'location' => center,
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Absence__c', 'id' => past.Id, 'name' => 'An absence',
                    'fields' => new Map<String, Object>{ 'reason__c' => 'Flu' } } }
            }));
            answer = erase(center, t.Id, 'Ana Example');
        }
        Test.stopTest();
        Assert.areEqual(true, changed.get('ok'), String.valueOf(changed));
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        Map<String, Object> after = (Map<String, Object>) ((Map<String, Object>) ((List<Object>) JSON.deserializeUntyped(
            [SELECT Records__c FROM Kvell_Change__c WHERE Label__c = 'Changed an absence again'].Records__c
        ))[0]).get('after');
        Assert.isTrue(after.containsKey('Reason__c'), String.valueOf(after));
        Assert.isFalse(after.containsKey('reason__c'), String.valueOf(after));
        Assert.areEqual(null, after.get('Reason__c'));
        String kept = [SELECT Records__c FROM Kvell_Change__c WHERE Id = :old.Id].Records__c;
        Assert.isFalse(kept.contains('Surgery'), kept);
        Assert.areEqual(null, [SELECT Reason__c FROM Kvell_Absence__c WHERE Id = :past.Id].Reason__c);
    }

    // HIST-29 (a teacher another change, such as an erasure, holds past Salesforce's wait)
    @IsTest
    static void aChangeMeetingATeacherHeldElsewhereIsAskedToTryAgain() {
        User admin = person('Jordan', false);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c cara = new Kvell_Teacher__c(Center__c = center, Name = 'Cara Float', Role__c = 'Float', Active__c = true);
        insert cara;
        KvellDoor.teachersBusyInTest = true;
        Map<String, Object> added;
        Test.startTest();
        System.runAs(admin) {
            added = KvellDoor.apply(JSON.serialize(new Map<String, Object>{
                'label' => 'Added an absence', 'area' => 'Absences', 'action' => 'Added', 'seen' => fresh(), 'location' => center,
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Absence__c', 'ref' => 'a', 'name' => 'An absence',
                    'fields' => new Map<String, Object>{ 'Teacher__c' => cara.Id, 'Date__c' => '2020-01-07' } } }
            }));
        }
        Test.stopTest();
        Assert.areEqual('Someone is changing that teacher right now. Please try again in a moment. Nothing was saved.', added.get('message'), String.valueOf(added));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Absence__c]);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c]);
    }

    // HIST-35 (the teachers of the covers a program's day takes off are locked first, as an erasure locks them: one held
    // elsewhere is met in Kvell's words, with nothing saved)
    @IsTest
    static void aProgramDayTakenOffMeetingATeacherHeldElsewhereIsAskedToTryAgain() {
        User admin = person('Jordan', false);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c cara = new Kvell_Teacher__c(Center__c = center, Name = 'Cara Float', Role__c = 'Float', Active__c = true);
        insert cara;
        Kvell_Program__c gym = new Kvell_Program__c(
            Center__c = center, Name = 'Saturday Family Gym', Active__c = true, Place__c = 'Gym',
            Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0), Staff_Needed__c = 1
        );
        insert gym;
        Kvell_Program_Day__c day = new Kvell_Program_Day__c(Center__c = center, Program__c = gym.Id, Date__c = Date.newInstance(2020, 1, 4));
        insert day;
        insert new Kvell_Cover__c(
            Teacher__c = cara.Id, Program__c = gym.Id, Date__c = Date.newInstance(2020, 1, 4),
            Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0)
        );
        KvellDoor.teachersBusyInTest = true;
        Map<String, Object> taken;
        Test.startTest();
        System.runAs(admin) {
            taken = KvellDoor.apply(JSON.serialize(new Map<String, Object>{
                'label' => 'Took Saturday Family Gym off', 'area' => 'Programs', 'action' => 'Removed', 'seen' => fresh(), 'location' => center,
                'words' => new Map<String, Object>{ 'teacher' => 'educator' }, // KIND-13
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Program_Day__c', 'id' => day.Id, 'name' => 'Saturday Family Gym' } }
            }));
        }
        Test.stopTest();
        Assert.areEqual('refused', taken.get('kind'), String.valueOf(taken));
        Assert.areEqual('Someone is changing that educator right now. Please try again in a moment. Nothing was saved.', taken.get('message'), String.valueOf(taken));
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Program_Day__c]);
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Cover__c]);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c]);
    }

    // HIST-31 (a row another change holds past Salesforce's wait, met during the erasure: in Kvell's words, nothing erased)
    @IsTest
    static void anErasureMeetingARowHeldElsewhereIsAskedToTryAgainWithNothingErased() {
        User overseer = person('Dana', true);
        Id center = KvellTestLocations.add('Maple Example', 'America/New_York');
        Kvell_Teacher__c t = ana(center);
        KvellDoor.eraseBusyInTest = true;
        Map<String, Object> answer;
        Test.startTest();
        System.runAs(overseer) {
            answer = erase(center, t.Id, 'Ana Example');
        }
        Test.stopTest();
        Assert.areEqual('refused', answer.get('kind'), String.valueOf(answer));
        Assert.areEqual('Someone is changing that teacher right now. Please try again in a moment. Nothing was erased.', answer.get('message'), String.valueOf(answer));
        nothingErased(t.Id);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c]);
    }

    // HIST-30's matching, asked of a position's title: a full name of two words or more, whole, and never a first name alone.
    @IsTest
    static void aTitleHoldsAFullNameOrDoesNot() {
        Set<String> names = new Set<String>{ 'Ana Example', 'Sam', null, '' };
        for (String title : new List<String>{ 'Ana Example', 'For ana   EXAMPLE\'s room', 'Cover (Ana Example)' }) Assert.isTrue(KvellErase.namesSomeone(title, names), title);
        for (String title : new List<String>{ 'Ana', 'Sam', 'Head of art', 'Ana Examples', 'Ana Example-Lead', 'Joana Example', '', null, 'Ana Example ' + 'x'.repeat(80) }) Assert.isFalse(KvellErase.namesSomeone(title, names), 'not ' + title);
        Assert.isFalse(KvellErase.namesSomeone('Ana Example', new Set<String>()), 'nobody\'s name');
        // The quick look before it folds letters and apostrophes as the look itself does, so it passes none of these by.
        Assert.isTrue(KvellErase.namesSomeone('Lead: KIM O\u2019WEI\u1E9E', new Set<String>{ 'Kim O\'Wei\u00DF' }), 'a capital sharp s and a curly apostrophe');
        Assert.isFalse(KvellErase.namesSomeone('Example, Ana', names), 'its words, but not the name');
    }

    // HIST-25
    @IsTest
    static void namesAreComparedIgnoringCaseAndSpaces() {
        Assert.isTrue(KvellErase.sameName('  ana   EXAMPLE ', 'Ana Example'));
        Assert.isTrue(KvellErase.sameName('Ana' + String.fromCharArray(new List<Integer>{ 160 }) + 'Example', 'Ana Example')); // a no-break space
        Assert.isFalse(KvellErase.sameName('Ana', 'Ana Example'));
        Assert.isFalse(KvellErase.sameName('AnaExample', 'Ana Example'));
    }
}
