/**
 * Erasing a person's details in a department the super admin doesn't open (KvellEraseElsewhere; docs/engineering/access-door.md,
 * "Erasing a person"), with real, separate people: what only Salesforce has, beyond the shared access door cases
 * (KvellAccessDoorCasesTest). Dana is a super admin and opens nothing, Blake is let in to Maple, and Ana, a removed person's
 * account, is called what Maple's inactive teacher is. Every name is invented.
 */
@IsTest
private class KvellEraseElsewhereTest {
    private static final String NOT_YET = 'This person can\'t be erased yet. Their department has to make them inactive and clear what is still planned. Nothing was erased.';

    private static Id maple;
    private static Map<String, User> people = new Map<String, User>();

    @TestSetup
    static void oneLocationAndThreePeople() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Dana', 'Blake', 'Ana' }) KvellTestAccess.person(first, new List<String>{ 'Kvell_Admin' }, null);
        }
        Id location = KvellTestLocations.forPeopleChosen('Maple Example', KvellTestAccess.ZONE);
        insert new Kvell_Teacher__c(Center__c = location, Name = 'Ana Example', Role__c = 'Lead', Active__c = false, Email__c = 'ana@example.invalid', Mobile__c = '555-0142', Employee_Number__c = '41');
    }

    /** Moved over, Ana Example's account removed; a position there, and the entry that added it, are called after her. */
    private static void moveOver() {
        maple = [SELECT Id FROM Kvell_Center__c].Id;
        people = KvellTestAccess.people();
        Map<String, Object> ana = KvellTestAccess.user(people.get('Ana').Id, false);
        ana.put('Removed', true);
        Map<String, Object> position = KvellTestAccess.position((String) maple, people.get('Blake').Id, KvellTestAccess.day(-30), null);
        position.put('Title', 'Director (was Ana Example)');
        KvellTestAccess.moveOver(KvellTestAccess.center(
            new List<Object>{ KvellTestAccess.part((String) maple, null) },
            new List<Object>{ KvellTestAccess.user(people.get('Dana').Id, true), KvellTestAccess.user(people.get('Blake').Id, false), ana },
            new List<Object>{ position }, new List<Object>()
        ));
        KvellTestAccess.past('insert', new Kvell_Access_Entry__c(Seq__c = 0, What__c = 'addedPosition', Body__c = JSON.serialize(new Map<String, Object>{
            'At' => '2026-12-01T15:00:00.000Z', 'By' => people.get('Dana').Id, 'What' => 'addedPosition', 'Part' => (String) maple, 'Title' => 'Director (was Ana Example)'
        })));
        update new Kvell_Center__c(Id = maple); // the queue's from here on
        KvellTestAccess.run(false);
    }

    private static Kvell_Teacher__c teacher() {
        return [SELECT Id, Name, Email__c, Mobile__c, Employee_Number__c, Active__c, Erased__c FROM Kvell_Teacher__c WHERE Center__c = :maple AND Role__c = 'Lead'];
    }

    private static Map<String, Object> find(String first, String name, String idNumber) {
        Map<String, Object> answer;
        System.runAs(people.get(first)) {
            answer = KvellPeople.findToErase(name, idNumber);
        }
        return answer;
    }

    private static Map<String, Object> erase(String first, Id teacherId, Object seen) {
        return erase(first, teacherId, seen, 'ana  example');
    }

    private static Map<String, Object> erase(String first, Id teacherId, Object seen, String name) {
        String change = JSON.serialize(new Map<String, Object>{ 'erase' => teacherId, 'name' => name, 'seen' => seen, 'elsewhere' => true });
        Map<String, Object> answer;
        System.runAs(people.get(first)) {
            answer = KvellController.applyChange(change);
        }
        return answer;
    }

    private static String fresh() {
        return JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '');
    }

    /** All an erasure could change, as text. */
    private static String everything() {
        return JSON.serialize(new List<Object>{
            [SELECT Name, Email__c, Mobile__c, Employee_Number__c, Active__c, Erased__c FROM Kvell_Teacher__c ORDER BY Id], [SELECT Id FROM Kvell_Change__c],
            [SELECT Body_1__c FROM Kvell_Access__c], [SELECT Body__c FROM Kvell_Access_Entry__c ORDER BY Seq__c]
        });
    }

    // ACCESS-53: Salesforce shows a super admin nothing there, and Kvell finds one person by a whole name, and erases them.
    @IsTest
    static void aPersonIsFoundAndErasedWhereTheSuperAdminOpensNothing() {
        moveOver();
        Id teacherId = teacher().Id;
        Assert.isFalse(KvellTestAccess.seen(people.get('Dana')).contains('Maple'), 'Salesforce doesn\'t show her Maple');
        Test.startTest(); // its own count of queries
        Map<String, Object> found = find('Dana', ' ana   EXAMPLE ', null);
        Assert.areEqual(new Set<String>{ 'ok', 'now', 'found', 'id', 'name' }, found.keySet(), 'and nothing of where they are');
        Assert.areEqual('one', found.get('found'));
        Assert.areEqual(teacherId, found.get('id'));
        Assert.areEqual('Ana Example', found.get('name'));
        Map<String, Object> answer = erase('Dana', teacherId, fresh());
        Test.stopTest();
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        Assert.areEqual('Erased a person\'s details. ' + KvellErase.SAME_NAME_REMOVED, answer.get('said'));
        Kvell_Teacher__c t = teacher();
        Assert.areEqual(KvellErase.FORMER, t.Name);
        Assert.isTrue(t.Erased__c && t.Email__c == null && t.Mobile__c == null && t.Employee_Number__c == null, String.valueOf(t));
        Kvell_Change__c line = [SELECT Id, Label__c, Group__c, Center__c, CreatedById, Records__c FROM Kvell_Change__c];
        Assert.areEqual(line.Id, answer.get('entryId'));
        Assert.areEqual(KvellErase.LABEL, line.Label__c);
        Assert.areEqual(KvellErase.GROUP_ID, line.Group__c);
        Assert.areEqual(maple, line.Center__c);
        Assert.areEqual(people.get('Dana').Id, line.CreatedById, 'the line is hers');
        Assert.isFalse(line.Records__c.contains('Ana'), line.Records__c);
        Map<String, Object> center = KvellAccessStore.read();
        Assert.areEqual('Director (was Former teacher)', KvellMay.records(center.get('positions'))[0].get('Title'));
        Map<String, Object> entry = (Map<String, Object>) JSON.deserializeUntyped([SELECT Body__c FROM Kvell_Access_Entry__c].Body__c);
        Assert.areEqual('Director (was Former teacher)', entry.get('Title'), 'the entry that copied it too');
        Assert.areEqual((String) maple, entry.get('Part'), 'and nothing else in it');
    }

    // Two of one name are told apart by the ID number, and part of a name finds nobody.
    @IsTest
    static void aNameAloneOrWithANumberFindsOneOrNobody() {
        moveOver();
        insert new Kvell_Teacher__c(Center__c = maple, Name = 'Ana  Example', Role__c = 'Assistant', Active__c = true, Employee_Number__c = 'b7');
        Test.startTest(); // its own count of queries
        Assert.areEqual('several', find('Dana', 'Ana Example', ' ').get('found'));
        Map<String, Object> second = find('Dana', 'Ana Example', ' B7 ');
        Assert.areEqual('one', second.get('found'));
        Assert.areEqual([SELECT Id FROM Kvell_Teacher__c WHERE Role__c = 'Assistant'].Id, second.get('id'));
        for (String idNumber : new List<String>{ '99', '4' }) {
            Map<String, Object> other = find('Dana', 'Ana Example', idNumber);
            Assert.areEqual('otherNumber', other.get('found'), idNumber);
            Assert.isFalse(other.containsKey('id') || other.containsKey('name'), 'no more is said');
        }
        for (String name : new List<String>{ 'Ana', 'Example', '%', '_na Example', 'Ana Example Jr', ' ', null }) Assert.areEqual('none', find('Dana', name, null).get('found'), 'name: ' + name);
        Test.stopTest();
    }

    // Someone who is no super admin is told only that, by both, and nothing is changed.
    @IsTest
    static void onlyASuperAdminFindsOrErases() {
        moveOver();
        Id teacherId = teacher().Id;
        String before = everything();
        Test.startTest(); // its own count of queries
        try {
            find('Blake', 'Ana Example', null);
            Assert.fail('found');
        } catch (AuraHandledException e) {
            Assert.areEqual(KvellEraseElsewhere.ONLY, e.getMessage());
        }
        Map<String, Object> answer = erase('Blake', teacherId, fresh());
        Assert.areEqual('Only a super admin can erase a person\'s details. Nothing was erased.', answer.get('message'));
        Test.stopTest();
        Assert.areEqual(before, everything(), 'nothing is erased');
    }

    // Whatever is still planned there, or a change since, is told in a sentence that says nothing of it.
    @IsTest
    static void whyNotIsOneSentence() {
        moveOver();
        Id teacherId = teacher().Id;
        Test.startTest(); // its own count of queries
        Map<String, Object> late = erase('Dana', teacherId, '2020-01-06T15:00:00.000Z');
        Assert.areEqual('changed', late.get('kind'), String.valueOf(late));
        Assert.areEqual(KvellEraseElsewhere.CHANGED, late.get('message'));
        Assert.areEqual(NOT_YET, erase('Dana', teacherId, '2020-01-06T15:00:00.000Z', '?').get('message'), 'a wrong name, never that they changed');
        insert new Kvell_Meeting__c(Teacher__c = teacherId, Label__c = 'Staff meeting', Meeting_Key__c = 'm-staff', Weekday__c = 'Monday', Start_Time__c = Time.newInstance(12, 0, 0, 0), End_Time__c = Time.newInstance(13, 0, 0, 0));
        String before = everything();
        Assert.areEqual(NOT_YET, erase('Dana', teacherId, fresh()).get('message'), 'a meeting place');
        Assert.areEqual(NOT_YET, erase('Dana', people.get('Ana').Id, fresh()).get('message'), 'no teacher at all');
        Test.stopTest();
        Assert.areEqual(before, everything(), 'nothing is erased');
    }

    // HIST-31: Salesforce's limits refuse it whole, in words that tell nothing of how much the department holds.
    @IsTest
    static void tooMuchForOneGoTellsNothingOfTheDepartment() {
        moveOver();
        Id teacherId = teacher().Id;
        List<Kvell_Change__c> lines = new List<Kvell_Change__c>();
        for (Integer i = 0; i < 2; i++) lines.add(new Kvell_Change__c(Center__c = maple, Label__c = 'Changed Ana Example', Area__c = 'Teachers', Action__c = 'Changed', Records__c = '[]'));
        insert lines;
        String before = everything();
        Test.startTest(); // its own count of queries
        KvellErase.MOST_REWRITTEN = 1; // two entries to rewrite
        Map<String, Object> answer = erase('Dana', teacherId, fresh());
        Test.stopTest();
        Assert.areEqual('refused', answer.get('kind'), String.valueOf(answer));
        Assert.areEqual(KvellEraseElsewhere.NOT_IN_ONE_GO, answer.get('message'));
        Assert.areEqual(before, everything(), 'nothing is erased');
    }

    // While someone else changes access, nobody is erased: names go from access in the same save.
    @IsTest
    static void anErasureWaitsForAccess() {
        moveOver();
        Id teacherId = teacher().Id;
        String before = everything();
        Test.startTest(); // its own count of queries
        KvellAccessStore.busyInTest = true;
        Assert.areEqual('Someone is changing access right now. Please try again in a moment. Nothing was erased.', erase('Dana', teacherId, fresh()).get('message'));
        KvellAccessStore.busyInTest = false;
        Test.stopTest();
        Assert.areEqual(before, everything(), 'nothing is erased');
    }

    // Before a center is moved over neither is there: the find says so, and an erasure is at the location the change names, as ever.
    @IsTest
    static void aCenterNotMovedOverHasNeither() {
        maple = [SELECT Id FROM Kvell_Center__c].Id;
        people = KvellTestAccess.people();
        String before = JSON.serialize(teacher());
        Test.startTest();
        try {
            find('Dana', 'Ana Example', null);
            Assert.fail('found');
        } catch (AuraHandledException e) {
            Assert.areEqual(KvellPeople.NOT_SET_UP, e.getMessage());
        }
        Assert.areEqual('refused', erase('Dana', teacher().Id, fresh()).get('kind'));
        Test.stopTest();
        Assert.areEqual(before, JSON.serialize(teacher()), 'nothing is erased');
    }
}
