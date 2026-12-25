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
        KvellTestAccess.giveToQueue();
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
        return erase(first, new Map<String, Object>{ 'erase' => teacherId, 'name' => name, 'seen' => seen, 'elsewhere' => true });
    }

    private static Map<String, Object> erase(String first, Map<String, Object> sent) {
        String change = JSON.serialize(sent);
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

    // ACCESS-53 ACCESS-70: Salesforce shows a super admin nothing there, and Kvell finds one person by a whole name, and erases them.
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

    // ACCESS-70: Someone who is no super admin is told only that, by both, and nothing is changed.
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

    // ---------- one person with several jobs (DATA-82) ----------

    private static final List<String> NAMES = new List<String>{ 'Ana Example', 'Zoe Quill', 'Anna Sample' };
    private static final Date LONG_PAST = Date.newInstance(2020, 1, 6);

    /** Ana's jobs, in the order they were joined: Ana Example at Maple, Zoe Quill at Birch, Anna Sample at Cedar; moved over, and Dana let in to Maple when `opensMaple`. */
    private static List<Id> threeJobs(String joinedAt, Boolean opensMaple) {
        people = KvellTestAccess.people();
        for (String place : new List<String>{ 'Birch', 'Cedar' }) KvellTestLocations.forPeopleChosen(place + ' Example', KvellTestAccess.ZONE);
        Map<String, Id> places = KvellTestAccess.locations();
        maple = places.get('Maple');
        List<Kvell_Teacher__c> added = new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = places.get('Birch'), Name = NAMES[1], Role__c = 'Lead', Active__c = false, Email__c = 'zoe@example.invalid', Employee_Number__c = '41'),
            new Kvell_Teacher__c(Center__c = places.get('Cedar'), Name = NAMES[2], Role__c = 'Lead', Active__c = false, Mobile__c = '555-0177', Employee_Number__c = '41')
        };
        insert added;
        List<Id> jobs = new List<Id>{ teacher().Id, added[0].Id, added[1].Id };
        List<Object> parts = new List<Object>();
        for (Id place : places.values()) parts.add(KvellTestAccess.part((String) place, null));
        Map<String, Object> position = KvellTestAccess.position((String) maple, people.get('Blake').Id, KvellTestAccess.day(-30), null);
        position.put('Title', 'Director (was Zoe Quill)');
        List<Object> letIns = new List<Object>();
        if (opensMaple) letIns.add(KvellTestAccess.letIn((String) maple, people.get('Dana').Id, KvellTestAccess.day(-30), null));
        KvellTestAccess.moveOver(KvellTestAccess.center(
            parts, new List<Object>{ KvellTestAccess.user(people.get('Dana').Id, true), KvellTestAccess.user(people.get('Blake').Id, false) }, new List<Object>{ position }, letIns
        ));
        KvellTestAccess.giveToQueue();
        KvellTestAccess.run(false);
        List<SObject> rows = new List<SObject>();
        for (Integer i = 0; i < jobs.size(); i++) {
            rows.add(new Kvell_Person_Job__c(
                Person__c = 'p1', Job__c = String.valueOf(jobs[i]), By__c = String.valueOf(people.get('Blake').Id),
                At__c = i < 2 ? '2026-12-01T15:00:00.000Z' : joinedAt, Number__c = String.valueOf(41 + i)
            ));
        }
        KvellTestAccess.past('insert', rows);
        return jobs;
    }

    /** At each location one of every kind of record an erasure looks through, and 30 lines of history, each naming Ana as another location does. */
    private static void namedEverywhere() {
        List<Id> places = new List<Id>();
        for (String place : new List<String>{ 'Maple', 'Birch', 'Cedar' }) places.add(KvellTestAccess.locations().get(place));
        List<Kvell_Teacher__c> others = new List<Kvell_Teacher__c>();
        List<Kvell_Room__c> rooms = new List<Kvell_Room__c>();
        for (Integer i = 0; i < 3; i++) {
            others.add(new Kvell_Teacher__c(Center__c = places[i], Name = 'Bo Float', Role__c = 'Float', Active__c = true, Employee_Number__c = String.valueOf(60 + i)));
            rooms.add(new Kvell_Room__c(Center__c = places[i], Name = 'Blue Room', Active__c = true, Child_Count__c = 8));
        }
        insert others;
        insert rooms;
        Time nine = Time.newInstance(9, 0, 0, 0);
        Time ten = Time.newInstance(10, 0, 0, 0);
        List<Kvell_Program__c> programs = new List<Kvell_Program__c>();
        List<Kvell_Age_Group__c> ageGroups = new List<Kvell_Age_Group__c>();
        List<Kvell_Absence__c> absences = new List<Kvell_Absence__c>();
        List<Kvell_Request__c> requests = new List<Kvell_Request__c>();
        List<Kvell_Message__c> messages = new List<Kvell_Message__c>();
        List<Kvell_Message_Template__c> templates = new List<Kvell_Message_Template__c>();
        List<Kvell_Override__c> notes = new List<Kvell_Override__c>();
        List<Kvell_Special_Day__c> specialDays = new List<Kvell_Special_Day__c>();
        List<Kvell_Meeting__c> meetings = new List<Kvell_Meeting__c>();
        List<Kvell_Daily_Count__c> counts = new List<Kvell_Daily_Count__c>();
        List<Kvell_Calendar_Event__c> events = new List<Kvell_Calendar_Event__c>();
        List<Kvell_Change__c> lines = new List<Kvell_Change__c>();
        for (Integer i = 0; i < 3; i++) {
            String name = NAMES[Math.mod(i + 1, 3)];
            programs.add(new Kvell_Program__c(Center__c = places[i], Name = 'Gym', Active__c = true, Place__c = 'The hall', Start_Time__c = nine, End_Time__c = ten, Staff_Needed__c = 1));
            ageGroups.add(new Kvell_Age_Group__c(Center__c = places[i], Name = 'Toddlers', Children_Per_Teacher__c = 4));
            absences.add(new Kvell_Absence__c(Teacher__c = others[i].Id, Date__c = LONG_PAST, Reason__c = 'Lunch with ' + name));
            requests.add(new Kvell_Request__c(Center__c = places[i], Teacher__c = others[i].Id, Source__c = 'Paste', Status__c = 'Set aside', Text__c = 'Swap with ' + name));
            messages.add(new Kvell_Message__c(Teacher__c = others[i].Id, Date__c = LONG_PAST, Status__c = 'Sent', Channel__c = 'Copy', Body__c = name + ' is out', Kind__c = 'New'));
            templates.add(new Kvell_Message_Template__c(Center__c = places[i], Name = 'Staff meeting', Kind__c = 'Own', Body__c = 'Ask ' + name));
            notes.add(new Kvell_Override__c(Room__c = rooms[i].Id, Date__c = LONG_PAST, Start_Time__c = nine, End_Time__c = ten, Note__c = name + ' knows'));
            specialDays.add(new Kvell_Special_Day__c(Center__c = places[i], Name = 'Trip with ' + name, Date__c = LONG_PAST, Closed__c = true));
            meetings.add(new Kvell_Meeting__c(Teacher__c = others[i].Id, Label__c = 'Talk with ' + name, Meeting_Key__c = 'm-' + i, Weekday__c = 'Monday', Start_Time__c = nine, End_Time__c = ten));
            counts.add(new Kvell_Daily_Count__c(Room__c = rooms[i].Id, Date__c = LONG_PAST, Count__c = 7, Source__c = 'Counted by ' + name));
            events.add(new Kvell_Calendar_Event__c(Center__c = places[i], Name = name + ' visits', First_Day__c = LONG_PAST, Last_Day__c = LONG_PAST));
        }
        insert programs;
        insert ageGroups;
        insert absences;
        insert requests;
        insert messages;
        insert templates;
        insert notes;
        insert specialDays;
        insert meetings;
        insert counts;
        insert events;
        insert new Kvell_Support_Log__c(Code__c = 'K1A-2BC', Where__c = 'Changed ' + NAMES[2], Detail__c = 'Made up');
        // Of each location's 30 lines three hold about 100 KB, three about 10 KB and the others little; all but the largest name her.
        String big = noteRecords('Room note at 9:00. '.repeat(5200));
        for (Integer n = 0; n < 30; n++) {
            for (Integer i = 0; i < 3; i++) {
                String name = NAMES[Math.mod(i + 1, 3)];
                Boolean isBig = Math.mod(n, 10) == 0;
                lines.add(new Kvell_Change__c(
                    Center__c = places[i], Label__c = isBig ? 'Noted a room' : 'Noted a room for ' + name, Area__c = 'Rooms', Action__c = 'Added', Group__c = 'g-' + n,
                    Records__c = isBig ? big : noteRecords((Math.mod(n, 10) == 5 ? 'Room note at 9:00. '.repeat(500) : '') + 'Ask ' + name)
                ));
            }
        }
        insert lines;
    }

    private static String noteRecords(String note) {
        return JSON.serialize(new List<Object>{ new Map<String, Object>{
            'o' => 'Kvell_Override__c', 'id' => 'a0X000000000001AAA', 'op' => 'create', 'name' => 'A note', 'before' => null, 'after' => new Map<String, Object>{ 'Note__c' => note }
        } });
    }

    /** All the text an erasure looks through, but the largest lines of the history, which name nobody. */
    private static String allText() {
        return JSON.serialize(new List<Object>{
            [SELECT Name, Email__c, Mobile__c FROM Kvell_Teacher__c], [SELECT Reason__c FROM Kvell_Absence__c], [SELECT Text__c FROM Kvell_Request__c], [SELECT Body__c FROM Kvell_Message__c],
            [SELECT Body__c FROM Kvell_Message_Template__c], [SELECT Note__c FROM Kvell_Override__c], [SELECT Name FROM Kvell_Special_Day__c], [SELECT Label__c FROM Kvell_Meeting__c],
            [SELECT Source__c FROM Kvell_Daily_Count__c], [SELECT Name FROM Kvell_Calendar_Event__c], [SELECT Where__c FROM Kvell_Support_Log__c],
            [SELECT Label__c, Records__c FROM Kvell_Change__c WHERE Label__c != 'Noted a room'], [SELECT Body_1__c FROM Kvell_Access__c]
        });
    }

    // DATA-82 HIST-31: three jobs, whatever is at each, take well under Salesforce's 100 queries, since every one is of all three at once, and
    // no more than half the processor time a call may take. Its messages say the time used by the end of each stage.
    @IsTest
    static void threeJobsFitInOneErasure() {
        List<Id> jobs = threeJobs('2026-12-01T15:00:00.000Z', false);
        namedEverywhere();
        Test.startTest(); // its own count of queries
        Integer before = Limits.getQueries();
        Map<String, Object> answer = erase('Dana', jobs[0], fresh());
        Integer queries = Limits.getQueries() - before;
        Integer milliseconds = Limits.getCpuTime();
        String used = queries + ' queries, ' + Limits.getDmlStatements() + ' saves, ' + milliseconds + ' ms (' + String.join(KvellErase.stages, ', ') + '), most heap ' + KvellErase.mostHeap;
        Test.stopTest();
        System.debug(LoggingLevel.WARN, 'KvellErase, one erasure of three jobs with 90 lines of history: ' + used);
        Assert.areEqual(true, answer.get('ok'), used + ' ' + answer);
        Assert.areEqual('Erased a person\'s details.', answer.get('said'), used);
        Assert.isTrue(queries < 80, used);
        Assert.isTrue(milliseconds < 5000, used);
        String text = allText();
        for (String gone : new List<String>{ 'Ana Example', 'Zoe Quill', 'Anna Sample', 'ana@example.invalid', 'zoe@example.invalid', '555-01' }) Assert.isFalse(text.contains(gone), gone + ' is left');
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Teacher__c WHERE Id IN :jobs AND Erased__c = true AND Name = :KvellErase.FORMER], 'every job is erased');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Person_Job__c], 'and nobody is joined');
        Set<Id> places = new Set<Id>();
        for (Kvell_Change__c line : [SELECT Center__c FROM Kvell_Change__c WHERE Label__c = :KvellErase.LABEL]) places.add(line.Center__c);
        Assert.areEqual(3, places.size(), 'each history has its line');
        Assert.areEqual(maple, [SELECT Center__c FROM Kvell_Change__c WHERE Id = :String.valueOf(answer.get('entryId'))].Center__c, 'the answer names that of the one erased from');
    }

    // DATA-82: joined after they were found, though no job of theirs was saved since, is told as one still active is. A `jobs` that is no list is as none.
    @IsTest
    static void someoneJoinedSinceTheyWereFoundIsNotErased() {
        List<Id> jobs = threeJobs(KvellAccessNow.written(Datetime.now().addMinutes(10)), false);
        String before = everything();
        Test.startTest(); // its own count of queries
        Map<String, Object> answer = erase('Dana', new Map<String, Object>{ 'erase' => jobs[0], 'name' => 'Ana Example', 'seen' => fresh(), 'elsewhere' => true, 'jobs' => 'text' });
        Test.stopTest();
        Assert.areEqual('refused', answer.get('kind'), String.valueOf(answer));
        Assert.areEqual(NOT_YET, answer.get('message'), 'never that it is a change');
        Assert.areEqual(before, everything(), 'nothing is erased');
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Person_Job__c], 'and they are joined still');
    }

    // DATA-82: whatever is named beside the one found, theirs, anyone's or no id at all, someone who doesn't open every department is answered the same.
    @IsTest
    static void namingAnotherJobTellsNothingOfWhoseItIs() {
        List<Id> jobs = threeJobs('2026-12-01T15:00:00.000Z', true);
        String before = everything();
        Test.startTest(); // its own count of queries
        for (List<Object> named : new List<List<Object>>{ new List<Object>{ jobs[0], jobs[1], jobs[2] }, new List<Object>{ jobs[0], 'no id\'s text', 7 }, new List<Object>{ null } }) {
            Map<String, Object> answer = erase('Dana', new Map<String, Object>{ 'erase' => jobs[0], 'name' => 'Ana Example', 'seen' => fresh(), 'location' => maple, 'jobs' => named });
            Assert.areEqual('changed', answer.get('kind'), named + ': ' + answer);
            Assert.areEqual(KvellErase.CHANGED, answer.get('message'), String.valueOf(named));
        }
        Test.stopTest();
        Assert.areEqual(before, everything(), 'nothing is erased');
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Person_Job__c], 'and they are joined still');
    }

    // DATA-82 HIST-31: the limits are for every job together; over one, none is erased, and someone who opens one of the departments isn't told how much there is.
    @IsTest
    static void tooMuchAtAllTheJobsTogetherErasesNone() {
        List<Id> jobs = threeJobs('2026-12-01T15:00:00.000Z', true);
        List<Kvell_Change__c> lines = new List<Kvell_Change__c>();
        for (Id place : KvellTestAccess.locations().values()) lines.add(new Kvell_Change__c(Center__c = place, Label__c = 'Changed Zoe Quill', Area__c = 'Teachers', Action__c = 'Changed', Records__c = '[]'));
        insert lines;
        String before = everything();
        Test.startTest(); // its own count of queries
        KvellErase.MOST_REWRITTEN = 2; // one entry to rewrite at each of the three
        Map<String, Object> answer;
        System.runAs(people.get('Dana')) {
            answer = KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'erase' => jobs[0], 'name' => 'Ana Example', 'seen' => fresh(), 'location' => maple }));
        }
        Test.stopTest();
        Assert.areEqual('refused', answer.get('kind'), String.valueOf(answer));
        Assert.areEqual(KvellEraseElsewhere.NOT_IN_ONE_GO, answer.get('message'));
        Assert.areEqual(before, everything(), 'nothing is erased');
        Assert.areEqual(3, [SELECT COUNT() FROM Kvell_Person_Job__c], 'and they are joined still');
    }
}
