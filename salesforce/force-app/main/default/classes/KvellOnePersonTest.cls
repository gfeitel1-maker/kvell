/**
 * One person with several jobs, as Salesforce keeps it (KvellOnePerson, KvellPersonJobs, the trigger on Kvell_Person_Job__c;
 * docs/engineering/access-one-person.md): what only Salesforce has, beyond the shared access door cases (KvellAccessDoorCasesTest, cases 265 on).
 * Maple, Birch and Cedar each have an Ana, and Maple a Bo too. Hana is let in to all three, Lee to Maple alone, and Nils has no Kvell
 * Admin. Ivan's name was taken out of Kvell. Every name is invented.
 */
@IsTest
private class KvellOnePersonTest {
    private static final String LAST_MONTH = '2026-12-01T15:00:00.000Z';
    private static final String FILE = 'file:made-up';

    private static Map<String, Id> places = new Map<String, Id>();
    private static Map<String, User> people = new Map<String, User>();
    private static Map<String, String> cards = new Map<String, String>(); // 'Maple Ana' -> the teacher's id

    @TestSetup
    static void threeLocationsAndFourPeople() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Hana', 'Lee' }) KvellTestAccess.person(first, new List<String>{ 'Kvell_Admin' }, null);
            for (String first : new List<String>{ 'Nils', 'Ivan' }) KvellTestAccess.person(first, new List<String>(), null);
        }
        List<Kvell_Teacher__c> teachers = new List<Kvell_Teacher__c>();
        Integer idNumber = 0;
        for (String place : new List<String>{ 'Maple', 'Birch', 'Cedar' }) {
            Id made = KvellTestLocations.forPeopleChosen(place + ' Example', KvellTestAccess.ZONE);
            idNumber++;
            teachers.add(new Kvell_Teacher__c(Center__c = made, Name = 'Ana Example', Role__c = 'Lead', Active__c = false, Employee_Number__c = String.valueOf(idNumber)));
            if (place == 'Maple') teachers.add(new Kvell_Teacher__c(Center__c = made, Name = 'Bo Example', Role__c = 'Lead', Active__c = false, Employee_Number__c = '4'));
        }
        insert teachers;
        insert new Kvell_Id_Series__c(Name = 'Center', Key__c = 'center', Last__c = 9);
    }

    private static void meet() {
        places = KvellTestAccess.locations();
        people = KvellTestAccess.people();
        for (Kvell_Teacher__c t : [SELECT Id, Name, Center__r.Name FROM Kvell_Teacher__c]) {
            cards.put(t.Center__r.Name.substringBefore(' ') + ' ' + t.Name.substringBefore(' '), String.valueOf(t.Id));
        }
    }

    /** Moved over, and Salesforce's shares matched to the question. */
    private static void moveOver() {
        meet();
        List<Object> parts = new List<Object>();
        List<Object> letIns = new List<Object>{ KvellTestAccess.letIn((String) places.get('Maple'), people.get('Lee').Id, KvellTestAccess.day(-30), null) };
        for (Id place : places.values()) {
            parts.add(KvellTestAccess.part((String) place, null));
            letIns.add(KvellTestAccess.letIn((String) place, people.get('Hana').Id, KvellTestAccess.day(-30), null));
        }
        Map<String, Object> ivan = KvellTestAccess.user(people.get('Ivan').Id, false);
        ivan.put('Removed', true);
        ivan.put('Erased', true);
        KvellTestAccess.moveOver(KvellTestAccess.center(
            parts, new List<Object>{ KvellTestAccess.user(people.get('Hana').Id, true), KvellTestAccess.user(people.get('Lee').Id, false), ivan }, new List<Object>(), letIns
        ));
        KvellTestAccess.giveToQueue();
        KvellTestAccess.run(false);
    }

    /** These cards said to be one person's, each with the ID number it has now, past the trigger. */
    private static List<Kvell_Person_Job__c> tie(String person, List<String> whose) {
        List<Kvell_Person_Job__c> rows = new List<Kvell_Person_Job__c>();
        for (String card : whose) {
            Id teacher = (Id) cards.get(card);
            String idNumber = [SELECT Employee_Number__c FROM Kvell_Teacher__c WHERE Id = :teacher].Employee_Number__c;
            rows.add(new Kvell_Person_Job__c(Person__c = person, Job__c = cards.get(card), By__c = String.valueOf(people.get('Hana').Id), At__c = LAST_MONTH, Number__c = idNumber));
        }
        KvellTestAccess.past('insert', rows);
        return rows;
    }

    private static List<Object> idsOf(List<String> whose) {
        List<Object> found = new List<Object>();
        for (String card : whose) found.add(cards.get(card));
        return found;
    }

    /** After anything saved here. */
    private static String fresh() {
        return KvellAccessNow.written(Datetime.now().addMinutes(1));
    }

    private static Map<String, Object> changedBy(String first, Map<String, Object> change) {
        Map<String, Object> answer;
        System.runAs(people.get(first)) {
            answer = KvellOnePerson.change(change);
        }
        return answer;
    }

    private static Map<String, Object> joining(String one, String other, List<String> jobs, Object seen) {
        return new Map<String, Object>{ 'do' => 'join', 'one' => cards.get(one), 'other' => cards.get(other), 'keep' => cards.get(one), 'jobs' => idsOf(jobs), 'seen' => seen };
    }

    private static Map<String, Object> apart(String job, List<String> jobs, Object seen) {
        return new Map<String, Object>{ 'do' => 'apart', 'job' => cards.get(job), 'jobs' => idsOf(jobs), 'seen' => seen };
    }

    private static List<Object> jobsSeenBy(String first, String card) {
        Map<String, Object> answer;
        System.runAs(people.get(first)) {
            answer = KvellOnePerson.jobsOf(cards.get(card));
        }
        Assert.areEqual(new Set<String>{ 'ok', 'now', 'jobs' }, answer.keySet(), 'what is answered');
        return (List<Object>) answer.get('jobs');
    }

    /** All that joining or taking apart could change, as text. */
    private static String everything() {
        return JSON.serialize(new List<Object>{
            [SELECT Id, Person__c, Job__c, By__c, At__c, Number__c FROM Kvell_Person_Job__c ORDER BY Id], [SELECT Id, Name, Employee_Number__c FROM Kvell_Teacher__c ORDER BY Id],
            [SELECT Id FROM Kvell_Change__c ORDER BY Id], [SELECT Last__c FROM Kvell_Id_Series__c], [SELECT Id FROM Kvell_Support_Log__c]
        });
    }

    private static void assertRefused(String words, Map<String, Object> answer, String before, String what) {
        Assert.areEqual(new Map<String, Object>{ 'ok' => false, 'kind' => 'refused', 'message' => words }, answer, what);
        Assert.areEqual(before, everything(), what + ': something was changed');
    }

    // ---------- the records ----------

    private static void assertNotByHand(String operation, Kvell_Person_Job__c row, String what) {
        try {
            KvellTestAccess.plainly(operation, row);
            Assert.fail(what + ': the ' + operation + ' went through');
        } catch (DmlException e) {
            Assert.isTrue(e.getMessage().contains(KvellPersonJobs.NOT_BY_HAND), what + ', ' + operation + ': ' + e.getMessage());
        }
    }

    // DATA-69: a plain save is refused whoever makes it, in system mode, where no missing permission can be what refuses it.
    @IsTest
    static void onlyKvellItselfSaysWhoIsJoined() {
        moveOver();
        Kvell_Person_Job__c row = tie('p1', new List<String>{ 'Maple Ana', 'Birch Ana' })[0];
        String before = everything();
        for (String first : new List<String>{ null, 'Hana' }) {
            User who = first == null ? new User(Id = UserInfo.getUserId()) : people.get(first);
            String what = first == null ? 'whoever runs the tests' : first;
            System.runAs(who) {
                assertNotByHand('insert', new Kvell_Person_Job__c(Person__c = 'p1', Job__c = cards.get('Cedar Ana'), By__c = 'x', At__c = LAST_MONTH, Number__c = '3'), what);
                assertNotByHand('update', new Kvell_Person_Job__c(Id = row.Id, Person__c = 'p2'), what);
                assertNotByHand('delete', new Kvell_Person_Job__c(Id = row.Id), what);
            }
        }
        Assert.areEqual(before, everything(), 'nothing has changed');
        KvellTestAccess.past('delete', new Kvell_Person_Job__c(Id = row.Id));
        assertNotByHand('undelete', new Kvell_Person_Job__c(Id = row.Id), 'one taken apart');
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Person_Job__c], 'it stays deleted');
    }

    // DATA-69: whoever saves at once, Salesforce itself keeps a job one person's.
    @IsTest
    static void aJobIsOnePersonsAtMost() {
        moveOver();
        tie('p1', new List<String>{ 'Maple Ana', 'Birch Ana' });
        try {
            tie('p2', new List<String>{ 'Maple Ana' });
            Assert.fail('a job joined twice');
        } catch (DmlException e) {
            Assert.areEqual(StatusCode.DUPLICATE_VALUE, e.getDmlType(0), e.getMessage());
        }
    }

    // DATA-70: nobody's own query, search, report or list finds who is joined, and a teacher's page has nothing of it.
    @IsTest
    static void whoIsJoinedIsNowhereAnyoneCanLook() {
        moveOver();
        tie('p1', new List<String>{ 'Maple Ana', 'Birch Ana' });
        Schema.SObjectType kind = Kvell_Person_Job__c.SObjectType;
        System.runAs(people.get('Hana')) {
            Schema.DescribeSObjectResult described = kind.getDescribe();
            Assert.isFalse(described.isAccessible() || described.isCreateable() || described.isUpdateable() || described.isDeletable(), 'it may be opened');
            Assert.isFalse(described.isSearchable(), 'it may be searched');
            try {
                Integer found = Database.countQuery('SELECT COUNT() FROM Kvell_Person_Job__c', AccessLevel.USER_MODE);
                Assert.fail('found: ' + found);
            } catch (QueryException e) {
                Assert.isTrue(KvellAnswers.isAccess(e), e.getMessage());
            }
        }
        for (Schema.ChildRelationship one : Kvell_Teacher__c.SObjectType.getDescribe().getChildRelationships()) {
            Assert.areNotEqual(String.valueOf(kind), String.valueOf(one.getChildSObject()), 'a teacher\'s page would list it');
        }
    }

    // DATA-69: a center that isn't moved over is asked nothing, and one where nobody is joined one small query, once.
    @IsTest
    static void nobodyJoinedCostsOneSmallQueryAndNoneBeforeTheMove() {
        meet();
        Id teacher = (Id) cards.get('Maple Ana');
        Assert.isFalse(KvellAccessStore.movedOver(), 'not moved over yet');
        Integer before = Limits.getQueries();
        Assert.isFalse(KvellPersonJobs.isJoined(teacher), 'nobody is');
        Assert.isTrue(KvellPersonJobs.areReadable(), 'nothing to read');
        Assert.areEqual(before, Limits.getQueries(), 'nothing is asked');
        moveOver();
        Assert.isTrue(KvellAccessStore.movedOver(), 'moved over');
        before = Limits.getQueries();
        Assert.isFalse(KvellPersonJobs.isJoined(teacher), 'nobody is, moved over');
        Assert.isFalse(KvellPersonJobs.isAnyoneJoinedAt(places.get('Maple')), 'nor there');
        Assert.isTrue(KvellPersonJobs.areReadable(), 'still nothing to read');
        Assert.areEqual(new List<Id>{ teacher }, KvellPersonJobs.sameAs(teacher), 'only itself');
        Assert.areEqual(before + 1, Limits.getQueries(), 'one query in all');
    }

    // DATA-74: records torn in any way are believed in none of it, but what they name is still kept from being changed.
    @IsTest
    static void tornRecordsJoinNobodyAndStillKeepWhatTheyName() {
        moveOver();
        List<Kvell_Person_Job__c> rows = tie('p1', new List<String>{ 'Maple Ana', 'Birch Ana' });
        Id teacher = (Id) cards.get('Maple Ana');
        Test.startTest(); // its own count of queries
        Assert.isTrue(KvellPersonJobs.areReadable(), 'whole');
        Kvell_Person_Job__c other = rows[1];
        Map<String, Kvell_Person_Job__c> torn = new Map<String, Kvell_Person_Job__c>{
            'no person' => new Kvell_Person_Job__c(Id = other.Id, Person__c = null),
            'another person, alone' => new Kvell_Person_Job__c(Id = other.Id, Person__c = 'p2'),
            'nobody who said so' => new Kvell_Person_Job__c(Id = other.Id, By__c = null),
            'no time' => new Kvell_Person_Job__c(Id = other.Id, At__c = null),
            'no number' => new Kvell_Person_Job__c(Id = other.Id, Number__c = null),
            'no teacher' => new Kvell_Person_Job__c(Id = other.Id, Job__c = 'nobody'),
            'two in one department' => new Kvell_Person_Job__c(Id = other.Id, Job__c = cards.get('Maple Bo'))
        };
        for (String what : torn.keySet()) {
            KvellTestAccess.past('update', torn.get(what));
            Assert.isFalse(KvellPersonJobs.areReadable(), what);
            Assert.isTrue(KvellPersonJobs.isJoined(teacher), what + ': the job it names is still kept');
            KvellTestAccess.past('update', new Kvell_Person_Job__c(Id = other.Id, Person__c = 'p1', Job__c = cards.get('Birch Ana'), By__c = other.By__c, At__c = LAST_MONTH, Number__c = '2'));
        }
        Assert.isTrue(KvellPersonJobs.areReadable(), 'whole again');
        Test.stopTest();
    }

    // ---------- joining and taking apart ----------

    // DATA-71: each department's history says only what changed there, and names no other job.
    @IsTest
    static void eachHistorySaysOnlyWhatChangedThere() {
        moveOver();
        Test.startTest(); // its own count of queries
        Map<String, Object> answer = changedBy('Hana', joining('Maple Ana', 'Birch Ana', new List<String>{ 'Maple Ana', 'Birch Ana' }, fresh()));
        Test.stopTest();
        Assert.areEqual(new Map<String, Object>{ 'ok' => true }, answer, 'joined, and no more is said');
        Kvell_Change__c line = [SELECT Center__c, Label__c, Area__c, Action__c, Group__c, Records__c, CreatedById FROM Kvell_Change__c];
        Assert.areEqual(places.get('Birch'), line.Center__c, 'only Birch\'s number changed');
        Assert.areEqual('ID number changed, Teachers, Changed', line.Label__c + ', ' + line.Area__c + ', ' + line.Action__c, 'what it says');
        Assert.isNull(line.Group__c, 'it is of no group');
        Assert.areEqual(people.get('Hana').Id, line.CreatedById, 'the line is hers');
        Assert.isTrue(line.Records__c.contains(cards.get('Birch Ana')), 'it names Birch\'s, in ' + line.Records__c);
        Assert.isFalse(line.Records__c.contains(cards.get('Maple Ana')), 'and not Maple\'s, in ' + line.Records__c);
        List<Object> jobs = jobsSeenBy('Hana', 'Birch Ana');
        Assert.areEqual(2, jobs.size(), 'both jobs');
        Assert.areEqual('Hana Example', ((Map<String, Object>) jobs[0]).get('by'), 'who said so');
        Assert.areEqual(0, jobsSeenBy('Lee', 'Maple Ana').size(), 'Lee opens one of them');
    }

    // DATA-70: a teacher changed since they were read, and nothing else, is why.
    @IsTest
    static void aTeacherChangedSinceIsWhy() {
        moveOver();
        List<String> both = new List<String>{ 'Maple Ana', 'Birch Ana' };
        Test.startTest(); // its own count of queries
        String before = everything();
        assertRefused(KvellOnePerson.NOT_JOINED, changedBy('Hana', joining('Maple Ana', 'Birch Ana', both, KvellAccessNow.written(Datetime.now().addDays(-1)))), before, 'read yesterday, saved today');
        Assert.areEqual(true, changedBy('Hana', joining('Maple Ana', 'Birch Ana', both, fresh())).get('ok'), 'the same, read again');
        Test.stopTest();
    }

    // DATA-70: joined since they were read, and nothing else, is why: no teacher shows it when the number stayed.
    @IsTest
    static void aJoinSinceIsWhy() {
        moveOver();
        List<String> both = new List<String>{ 'Maple Ana', 'Birch Ana' };
        List<Kvell_Person_Job__c> rows = tie('p1', both);
        KvellTestAccess.past('update', new Kvell_Person_Job__c(Id = rows[1].Id, At__c = KvellAccessNow.written(Datetime.now().addHours(1))));
        Test.startTest(); // its own count of queries
        String before = everything();
        assertRefused(KvellOnePerson.NOT_APART, changedBy('Hana', apart('Maple Ana', both, fresh())), before, 'joined later than they were read');
        KvellTestAccess.past('update', new Kvell_Person_Job__c(Id = rows[1].Id, At__c = LAST_MONTH));
        Assert.areEqual(true, changedBy('Hana', apart('Maple Ana', both, fresh())).get('ok'), 'joined before');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Person_Job__c], 'one job alone is nobody joined');
        Test.stopTest();
    }

    // DATA-70: the jobs whoever asks saw have to be those it is about, no more, no fewer and no others.
    @IsTest
    static void otherJobsThanTheySawIsWhy() {
        moveOver();
        tie('p1', new List<String>{ 'Maple Ana', 'Birch Ana' });
        Test.startTest(); // its own count of queries
        String before = everything();
        List<Object> told = new List<Object>{
            null, 'text', idsOf(new List<String>{ 'Maple Ana' }), idsOf(new List<String>{ 'Maple Ana', 'Cedar Ana' }), idsOf(new List<String>{ 'Maple Ana', 'Birch Ana', 'Cedar Ana' })
        };
        for (Object jobs : told) {
            Map<String, Object> change = apart('Maple Ana', new List<String>(), fresh());
            change.put('jobs', jobs);
            assertRefused(KvellOnePerson.NOT_APART, changedBy('Hana', change), before, 'told ' + jobs);
        }
        Test.stopTest();
    }

    // DATA-70: someone else changing access, or numbering teachers, at that moment is answered in the same words, with nothing kept for support.
    @IsTest
    static void someoneElseAtItAtThatMomentIsToldTheSame() {
        moveOver();
        List<String> both = new List<String>{ 'Maple Ana', 'Birch Ana' };
        Test.startTest(); // its own count of queries
        String before = everything();
        KvellAccessStore.busyInTest = true;
        assertRefused(KvellOnePerson.NOT_JOINED, changedBy('Hana', joining('Maple Ana', 'Birch Ana', both, fresh())), before, 'the access lock');
        KvellAccessStore.busyInTest = false;
        KvellIdNumbers.busyInTest = true;
        assertRefused(KvellOnePerson.NOT_JOINED, changedBy('Hana', joining('Maple Ana', 'Birch Ana', both, fresh())), before, 'the ID numbers');
        KvellIdNumbers.busyInTest = false;
        Assert.areEqual(true, changedBy('Hana', joining('Maple Ana', 'Birch Ana', both, fresh())).get('ok'), 'and then it goes through');
        Test.stopTest();
    }

    // DATA-64 DATA-71: with neither number they had free, and no room for another, they stay joined.
    @IsTest
    static void withNoNumberLeftTheyStayJoined() {
        moveOver();
        List<String> both = new List<String>{ 'Maple Ana', 'Birch Ana' };
        tie('p1', both);
        update new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Id = (Id) cards.get('Birch Ana'), Employee_Number__c = '1'), new Kvell_Teacher__c(Id = (Id) cards.get('Maple Bo'), Employee_Number__c = '2')
        };
        Kvell_Id_Series__c series = [SELECT Id, Last__c FROM Kvell_Id_Series__c];
        series.Last__c = KvellIdNumbers.MOST;
        update series;
        Test.startTest(); // its own count of queries
        String before = everything();
        assertRefused(KvellOnePerson.NOT_APART, changedBy('Hana', apart('Birch Ana', both, fresh())), before, 'no number left');
        series.Last__c = 9;
        update series;
        Assert.areEqual(true, changedBy('Hana', apart('Birch Ana', both, fresh())).get('ok'), 'there is one now');
        Test.stopTest();
        Id birch = (Id) cards.get('Birch Ana');
        Assert.areEqual('10', [SELECT Employee_Number__c FROM Kvell_Teacher__c WHERE Id = :birch].Employee_Number__c, 'the next');
        Assert.areEqual(10, [SELECT Last__c FROM Kvell_Id_Series__c].Last__c.intValue(), 'and it is the last made');
    }

    // DATA-70: with no Kvell Admin, someone is told what they would be of anyone; a name taken out of Kvell isn't said.
    @IsTest
    static void whoeverHasNoAccessIsToldNothingAndANameTakenOutIsNotSaid() {
        moveOver();
        List<String> both = new List<String>{ 'Maple Ana', 'Birch Ana' };
        List<Kvell_Person_Job__c> rows = tie('p1', both);
        KvellTestAccess.past('update', new Kvell_Person_Job__c(Id = rows[0].Id, By__c = String.valueOf(people.get('Ivan').Id)));
        Test.startTest(); // its own count of queries
        String before = everything();
        assertRefused(KvellOnePerson.NOT_APART, changedBy('Nils', apart('Maple Ana', both, fresh())), before, 'Nils');
        Assert.areEqual(0, jobsSeenBy('Nils', 'Maple Ana').size(), 'someone joined');
        Assert.areEqual(0, jobsSeenBy('Nils', 'Maple Bo').size(), 'and someone who isn\'t');
        Map<String, Object> said = new Map<String, Object>();
        for (Object one : jobsSeenBy('Hana', 'Maple Ana')) said.put((String) ((Map<String, Object>) one).get('id'), ((Map<String, Object>) one).get('by'));
        Assert.areEqual(new Map<String, Object>{ cards.get('Maple Ana') => null, cards.get('Birch Ana') => 'Hana Example' }, said, 'who said so');
        Test.stopTest();
    }

    // ---------- a location opened from a file ----------

    /** Cedar as a Kvell file opened by Hana left it: one line in its history, later than anything saved there. */
    private static Id cedarFromAFile() {
        Id cedar = places.get('Cedar');
        Id line;
        System.runAs(people.get('Hana')) {
            line = KvellDoor.log(cedar, '1 record from a Kvell file', 'Teachers', 'Added', FILE, new List<Map<String, Object>>(), null);
        }
        Test.setCreatedDate(line, Datetime.now().addMinutes(5));
        return cedar;
    }

    // DATA-73 FILE-10: someone joined there counts as a change, and nothing else here does.
    @IsTest
    static void someoneJoinedInALocationOpenedFromAFileCountsAsAChange() {
        moveOver();
        Id cedar = cedarFromAFile();
        Test.startTest(); // its own count of queries: each look for a change since asks for every kind of record
        System.runAs(people.get('Hana')) {
            Assert.isTrue(KvellDoor.untouchedFromFile(cedar), 'as the file left it');
        }
        tie('p1', new List<String>{ 'Cedar Ana', 'Birch Ana' });
        System.runAs(people.get('Hana')) {
            Assert.isFalse(KvellDoor.untouchedFromFile(cedar), 'someone there is joined');
        }
        Test.stopTest();
    }

    // DATA-73 FILE-10: so the location stays, in the words for any that has teachers.
    @IsTest
    static void aLocationOpenedFromAFileWithSomeoneJoinedInItStays() {
        moveOver();
        Id cedar = cedarFromAFile();
        tie('p1', new List<String>{ 'Cedar Ana', 'Birch Ana' });
        Test.startTest(); // its own count of queries
        Map<String, Object> answer;
        System.runAs(people.get('Hana')) {
            answer = KvellDoor.apply(JSON.serialize(new Map<String, Object>{
                'label' => 'Removed a location', 'area' => 'Setup', 'action' => 'Removed', 'seen' => KvellAccessNow.written(Datetime.now().addMinutes(10)), 'location' => (String) cedar,
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'removeLocation', 'o' => 'Kvell_Center__c', 'id' => (String) cedar, 'name' => 'Cedar Example' } }
            }));
        }
        Test.stopTest();
        Assert.areEqual(KvellLocations.IN_USE, answer.get('message'), 'it stays');
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Person_Job__c], 'and so does who is joined');
    }
}
