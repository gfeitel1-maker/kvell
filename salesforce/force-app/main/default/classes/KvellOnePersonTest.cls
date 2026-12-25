/**
 * One person with several jobs, as Salesforce keeps it (KvellOnePerson, KvellPersonJobs, the trigger on Kvell_Person_Job__c;
 * docs/engineering/access-one-person.md): what only Salesforce has, beyond the shared access door cases (KvellAccessDoorCasesTest, cases 265 on).
 * Maple, Birch and Cedar each have an Ana, and Maple a Bo too. Hana is let in to all three, Lee to Maple alone, and Nils has no Kvell
 * Admin. Ivan's name was taken out of Kvell. Every name is invented.
 *
 * An older version of Kvell put back leaves these tests in the org, so none is of what KvellDoor does: those are in KvellAccessSavesTest
 * and KvellAccessDoorCasesTest, which that version has its own of.
 */
@IsTest
private class KvellOnePersonTest {
    private static final String LAST_MONTH = '2026-12-01T15:00:00.000Z';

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
        KvellPersonJobs.forget(); // the version before's KvellTestAccess, which this class may be left beside, doesn't
    }

    private static void past(String operation, Kvell_Person_Job__c row) {
        past(operation, new List<Kvell_Person_Job__c>{ row });
    }

    /** Saved past the trigger. The flag is set here too: beside an older version, KvellTestAccess is that version's, and doesn't know it. */
    private static void past(String operation, List<Kvell_Person_Job__c> rows) {
        KvellPersonJobs.openInTest = true;
        try {
            KvellTestAccess.past(operation, rows);
        } finally {
            KvellPersonJobs.openInTest = false;
            KvellPersonJobs.forget();
        }
    }

    /** These cards said to be one person's, each with the ID number it has now, past the trigger. */
    private static List<Kvell_Person_Job__c> tie(String person, List<String> whose) {
        List<Kvell_Person_Job__c> rows = new List<Kvell_Person_Job__c>();
        for (String card : whose) {
            Id teacher = (Id) cards.get(card);
            String idNumber = [SELECT Employee_Number__c FROM Kvell_Teacher__c WHERE Id = :teacher].Employee_Number__c;
            rows.add(new Kvell_Person_Job__c(Person__c = person, Job__c = cards.get(card), By__c = String.valueOf(people.get('Hana').Id), At__c = LAST_MONTH, Number__c = idNumber));
        }
        past('insert', rows);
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
        past('delete', new Kvell_Person_Job__c(Id = row.Id));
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
            past('update', torn.get(what));
            Assert.isFalse(KvellPersonJobs.areReadable(), what);
            Assert.isTrue(KvellPersonJobs.isJoined(teacher), what + ': the job it names is still kept');
            past('update', new Kvell_Person_Job__c(Id = other.Id, Person__c = 'p1', Job__c = cards.get('Birch Ana'), By__c = other.By__c, At__c = LAST_MONTH, Number__c = '2'));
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
        past('update', new Kvell_Person_Job__c(Id = rows[1].Id, At__c = KvellAccessNow.written(Datetime.now().addHours(1))));
        Test.startTest(); // its own count of queries
        String before = everything();
        assertRefused(KvellOnePerson.NOT_APART, changedBy('Hana', apart('Maple Ana', both, fresh())), before, 'joined later than they were read');
        past('update', new Kvell_Person_Job__c(Id = rows[1].Id, At__c = LAST_MONTH));
        Assert.areEqual(true, changedBy('Hana', apart('Maple Ana', both, fresh())).get('ok'), 'joined before');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Person_Job__c], 'one job alone is nobody joined');
        Test.stopTest();
    }

    /** A line of this card's history that changed one of its details. */
    private static Kvell_Change__c changing(String card, String field, String was, String now) {
        return new Kvell_Change__c(
            Center__c = places.get(card.substringBefore(' ')), Label__c = 'Changed a teacher', Area__c = 'Teachers', Action__c = 'Changed',
            Records__c = JSON.serialize(new List<Object>{ new Map<String, Object>{
                'o' => 'Kvell_Teacher__c', 'id' => cards.get(card), 'op' => 'update', 'name' => 'Ana Example',
                'before' => new Map<String, Object>{ field => was }, 'after' => new Map<String, Object>{ field => now }
            } })
        );
    }

    // DATA-81: what is alike and not what it was when they were joined is said, wherever in the history; what changed before, or was put back since, is not.
    @IsTest
    static void whoeverTakesThemApartIsToldWhatStaysTheSame() {
        moveOver();
        List<String> both = new List<String>{ 'Maple Ana', 'Birch Ana' };
        tie('p1', both);
        update new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Id = (Id) cards.get('Maple Ana'), Email__c = 'ana@example.invalid', Mobile__c = '555-0142'),
            new Kvell_Teacher__c(Id = (Id) cards.get('Birch Ana'), Email__c = 'ana@example.invalid', Mobile__c = '555-0143')
        };
        Kvell_Change__c before = changing('Maple Ana', 'Name', 'Annie Example', 'Ana Example');
        List<Kvell_Change__c> lines = new List<Kvell_Change__c>{ before, changing('Birch Ana', 'Email__c', null, 'ana@example.invalid'), changing('Birch Ana', 'Mobile__c', null, '555-0143') };
        lines.add(changing('Birch Ana', 'Name', 'Ana Example', 'Zoe Quill'));
        lines.add(changing('Birch Ana', 'Name', 'Zoe Quill', 'Ana Example'));
        for (Integer i = 0; i < 40; i++) lines.add(changing('Maple Bo', 'Email__c', null, 'bo' + i + '@example.invalid'));
        insert lines;
        Test.setCreatedDate(before.Id, Datetime.newInstanceGmt(2020, 1, 6, 12, 0, 0));
        for (Integer i = 1; i < 5; i++) Test.setCreatedDate(lines[i].Id, Datetime.now().addMinutes(i - 10));
        Test.startTest(); // its own count of queries
        Map<String, Object> answer = changedBy('Hana', apart('Birch Ana', both, fresh()));
        Test.stopTest();
        Assert.areEqual(new Map<String, Object>{
            'ok' => true, 'said' => 'Their email was changed while they were joined, and is the same on their cards. Change it where it belongs to the other person.'
        }, answer, 'the email alone');
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Teacher__c WHERE Email__c = 'ana@example.invalid'], 'and it stays at both');
    }

    // DATA-81: lines as long as a line can be, after a run of short ones, are read few enough at a time to fit: 50 of them at once don't.
    @IsTest
    static void longLinesAfterShortOnesAreReadToo() {
        moveOver();
        List<String> both = new List<String>{ 'Maple Ana', 'Birch Ana' };
        tie('p1', both);
        update new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Id = (Id) cards.get('Maple Ana'), Email__c = 'ana@example.invalid'), new Kvell_Teacher__c(Id = (Id) cards.get('Birch Ana'), Email__c = 'ana@example.invalid')
        };
        List<Kvell_Change__c> brief = new List<Kvell_Change__c>();
        for (Integer i = 0; i < 15; i++) brief.add(changing('Maple Bo', 'Email__c', null, 'bo' + i + '@example.invalid'));
        insert brief;
        for (Kvell_Change__c line : brief) Test.setCreatedDate(line.Id, Datetime.now().addMinutes(-10));
        String big = JSON.serialize(new List<Object>{ new Map<String, Object>{
            'o' => 'Kvell_Override__c', 'id' => 'a0X000000000001AAA', 'op' => 'create', 'name' => 'A note', 'before' => null,
            'after' => new Map<String, Object>{ 'Note__c' => 'Room note at 9:00. '.repeat(6880) }
        } });
        Assert.isTrue(big.length() > 130000 && big.length() <= 131072, 'nearly as long as a line can be: ' + big.length());
        for (Integer chunk = 0; chunk < 5; chunk++) {
            List<Kvell_Change__c> rows = new List<Kvell_Change__c>();
            for (Integer i = 0; i < 10; i++) rows.add(new Kvell_Change__c(Center__c = places.get('Maple'), Label__c = 'Not returning', Area__c = 'Teachers', Action__c = 'Changed', Records__c = big));
            insert rows;
        }
        big = null; // the test's own copy
        Kvell_Change__c last = changing('Birch Ana', 'Email__c', null, 'ana@example.invalid');
        insert last;
        Test.setCreatedDate(last.Id, Datetime.now().addMinutes(1)); // after them all
        Test.startTest(); // its own count of queries
        Map<String, Object> answer = changedBy('Hana', apart('Birch Ana', both, fresh()));
        Test.stopTest();
        Assert.areEqual(new Map<String, Object>{
            'ok' => true, 'said' => 'Their email was changed while they were joined, and is the same on their cards. Change it where it belongs to the other person.'
        }, answer, 'what changed after them');
    }

    // DATA-81: whatever else a busy center does between the join and the change, more lines than are looked through, is passed over.
    @IsTest
    static void aBusyCentersOtherChangesDontHideIt() {
        moveOver();
        List<String> both = new List<String>{ 'Maple Ana', 'Birch Ana' };
        tie('p1', both);
        update new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Id = (Id) cards.get('Maple Ana'), Email__c = 'ana@example.invalid'), new Kvell_Teacher__c(Id = (Id) cards.get('Birch Ana'), Email__c = 'ana@example.invalid')
        };
        List<String> areas = new List<String>{ 'Covers', 'Absences', 'Schedules', 'Rooms', 'Setup', 'Requests', 'Messages' };
        List<Kvell_Change__c> others = new List<Kvell_Change__c>();
        for (Integer i = 0; i < KvellOnePerson.mostLooked + 50; i++) {
            others.add(new Kvell_Change__c(
                Center__c = places.get(Math.mod(i, 2) == 0 ? 'Maple' : 'Birch'), Label__c = 'Another change', Area__c = areas[Math.mod(i, areas.size())], Action__c = 'Changed', Records__c = '[]'
            ));
        }
        for (Integer i = 0; i < 50; i++) others.add(new Kvell_Change__c(Center__c = places.get('Maple'), Label__c = 'Added a teacher', Area__c = 'Teachers', Action__c = 'Added', Records__c = '[]'));
        insert others;
        Kvell_Change__c last = changing('Birch Ana', 'Email__c', null, 'ana@example.invalid');
        insert last;
        Test.setCreatedDate(last.Id, Datetime.now().addMinutes(1)); // after them all
        Test.startTest(); // its own count of queries
        Map<String, Object> answer = changedBy('Hana', apart('Birch Ana', both, fresh()));
        Test.stopTest();
        Assert.areEqual(new Map<String, Object>{
            'ok' => true, 'said' => 'Their email was changed while they were joined, and is the same on their cards. Change it where it belongs to the other person.'
        }, answer, 'what changed after them');
    }

    // DATA-81: in a history too long to look through it says what it found by where it stopped, and which it can't tell of, and they are taken apart all the same.
    @IsTest
    static void whereItStopsItSaysWhatItHasFound() {
        moveOver();
        List<String> both = new List<String>{ 'Maple Ana', 'Birch Ana' };
        tie('p1', both);
        update new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Id = (Id) cards.get('Maple Ana'), Email__c = 'ana@example.invalid', Mobile__c = '555-0142'),
            new Kvell_Teacher__c(Id = (Id) cards.get('Birch Ana'), Email__c = 'ana@example.invalid', Mobile__c = '555-0142')
        };
        List<Kvell_Change__c> lines = new List<Kvell_Change__c>{ changing('Birch Ana', 'Email__c', null, 'ana@example.invalid'), changing('Birch Ana', 'Mobile__c', null, '555-0142') };
        insert lines;
        for (Integer i = 0; i < 2; i++) Test.setCreatedDate(lines[i].Id, Datetime.now().addMinutes(i - 10));
        KvellOnePerson.mostLooked = 1;
        Test.startTest(); // its own count of queries
        Map<String, Object> answer = changedBy('Hana', apart('Birch Ana', both, fresh()));
        Test.stopTest();
        Assert.areEqual(new Map<String, Object>{
            'ok' => true, 'said' => 'Their email was changed while they were joined, and is the same on their cards. Change it where it belongs to the other person.',
            'unsure' => new List<String>{ 'name', 'mobile' }
        }, answer, 'the mobile, whose line it didn\'t reach, is only said to be the same, and so is the name');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Person_Job__c], 'and nobody is joined');
    }

    // DATA-81: with nothing found, only what it can't tell of; and a mobile neither card has is nobody's.
    @IsTest
    static void whatItCantTellOfIsSaidAlone() {
        moveOver();
        List<String> every = new List<String>{ 'Maple Ana', 'Birch Ana', 'Cedar Ana' };
        tie('p1', every);
        update new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Id = (Id) cards.get('Maple Ana'), Email__c = 'ana@example.invalid'),
            new Kvell_Teacher__c(Id = (Id) cards.get('Birch Ana'), Name = 'Annie Example', Email__c = 'ana@example.invalid')
        };
        KvellOnePerson.mostLooked = 0;
        Test.startTest(); // its own count of queries
        Map<String, Object> answer = changedBy('Hana', apart('Birch Ana', every, fresh()));
        Test.stopTest();
        Assert.areEqual(new Map<String, Object>{ 'ok' => true, 'unsure' => new List<String>{ 'email' } }, answer, 'the same at one of the others is enough, and a name of its own is left out');
    }

    // DATA-81: of two people made one, what changed while two of them alone were joined is said between those two, and of a pair joined only since, nothing.
    @IsTest
    static void whatChangedBeforeMoreWereJoinedIsStillSaid() {
        moveOver();
        List<String> every = new List<String>{ 'Maple Ana', 'Birch Ana', 'Cedar Ana' };
        List<Kvell_Person_Job__c> rows = tie('p1', every);
        String since = KvellAccessNow.written(Datetime.now().addMinutes(-5));
        String before = JSON.serialize(new List<Object>{ 'odd', new Map<String, Object>{ 'Person' => 'p2' }, new Map<String, Object>{ 'Person' => 'p2', 'At' => LAST_MONTH } });
        rows[0].Before__c = 'torn';
        for (Integer i = 1; i < 3; i++) {
            rows[i].Before__c = before;
            rows[i].At__c = since;
        }
        past('update', rows);
        List<Kvell_Teacher__c> alike = new List<Kvell_Teacher__c>();
        for (String card : every) alike.add(new Kvell_Teacher__c(Id = (Id) cards.get(card), Email__c = 'ana@example.invalid'));
        update alike;
        Kvell_Change__c line = changing('Birch Ana', 'Email__c', null, 'ana@example.invalid');
        insert line;
        Test.setCreatedDate(line.Id, Datetime.now().addMinutes(-10)); // before Maple's was joined with them
        Test.startTest(); // its own count of queries
        Assert.areEqual(new Map<String, Object>{ 'ok' => true }, changedBy('Hana', apart('Maple Ana', every, fresh())), 'joined with the others only since');
        Assert.areEqual(new Map<String, Object>{
            'ok' => true, 'said' => 'Their email was changed while they were joined, and is the same on their cards. Change it where it belongs to the other person.'
        }, changedBy('Hana', apart('Cedar Ana', new List<String>{ 'Birch Ana', 'Cedar Ana' }, fresh())), 'joined with Birch\'s then');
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
        past('update', new Kvell_Person_Job__c(Id = rows[0].Id, By__c = String.valueOf(people.get('Ivan').Id)));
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

    // SHOW-851 to SHOW-853: the teacher's card sends one change as JSON; anything else is refused as any other, and saves nothing.
    @IsTest
    static void theCardSendsItsChangeAsText() {
        moveOver();
        List<String> both = new List<String>{ 'Maple Ana', 'Birch Ana' };
        Test.startTest(); // its own count of queries
        String before = everything();
        System.runAs(people.get('Hana')) {
            for (String unread : new List<String>{ null, '', 'join', '[]', '"join"', '{"do":', '{"do":"join","note":"' + 'x'.repeat(KvellOnePerson.LONGEST_CHANGE) + '"}' }) {
                Assert.areEqual(new Map<String, Object>{ 'ok' => false, 'kind' => 'refused', 'message' => KvellOnePerson.NOT_JOINED }, KvellOnePerson.save(unread), 'what can\'t be read');
            }
        }
        Assert.areEqual(before, everything(), 'something was changed');
        System.runAs(people.get('Lee')) {
            Assert.areEqual(false, KvellOnePerson.save(JSON.serialize(joining('Maple Ana', 'Birch Ana', both, fresh()))).get('ok'), 'Lee opens Maple alone');
        }
        System.runAs(people.get('Hana')) {
            Assert.areEqual(new Map<String, Object>{ 'ok' => true }, KvellOnePerson.save(JSON.serialize(joining('Maple Ana', 'Birch Ana', both, fresh()))), 'joined');
        }
        Test.stopTest();
        Assert.areEqual(2, jobsSeenBy('Hana', 'Maple Ana').size(), 'one person');
        Assert.areEqual(0, jobsSeenBy('Lee', 'Maple Ana').size(), 'and Lee is told of none');
    }
}
