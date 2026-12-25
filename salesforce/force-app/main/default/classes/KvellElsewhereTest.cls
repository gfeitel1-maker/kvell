/**
 * What a location is told of someone's other jobs, as Salesforce does it (KvellElsewhere; docs/engineering/access-taken.md): what a
 * hundred people with two jobs each cost, and what only Salesforce has to look up. What each change marks and tells is the doors' shared
 * cases' to say (KvellAccessDoorCasesTest, cases 346 on). Maple and Birch have an Ana each, and a crowd each where a test makes one; Hana
 * is let in to both. Every name is invented.
 *
 * An older version of Kvell put back leaves these tests in the org, so none is of what KvellDoor or KvellController does.
 */
@IsTest
private class KvellElsewhereTest {
    private static final Integer MANY = 100;
    private static final String LAST_MONTH = '2026-12-01T15:00:00.000Z';
    private static final Datetime NOW = Datetime.newInstanceGmt(2026, 12, 23, 19, 4, 0);
    private static final Date THIS_DAY = Date.newInstance(2026, 12, 23); // a Wednesday

    private static Map<String, Id> places = new Map<String, Id>();
    private static Map<String, User> people = new Map<String, User>();

    @TestSetup
    static void twoLocations() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            KvellTestAccess.person('Hana', new List<String>{ 'Kvell_Admin' }, null);
        }
        for (String place : new List<String>{ 'Maple', 'Birch' }) KvellTestLocations.forPeopleChosen(place + ' Example', KvellTestAccess.ZONE);
    }

    /** Moved over, and Salesforce's shares matched to the question. */
    private static void moveOver() {
        places = KvellTestAccess.locations();
        people = KvellTestAccess.people();
        List<Object> parts = new List<Object>();
        List<Object> letIns = new List<Object>();
        for (Id place : places.values()) {
            parts.add(KvellTestAccess.part((String) place, null));
            letIns.add(KvellTestAccess.letIn((String) place, people.get('Hana').Id, KvellTestAccess.day(-30), null));
        }
        KvellTestAccess.moveOver(KvellTestAccess.center(parts, new List<Object>{ KvellTestAccess.user(people.get('Hana').Id, true) }, new List<Object>(), letIns));
        KvellTestAccess.giveToQueue();
        KvellTestAccess.run(false);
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

    /** Weekdays from one time to another, from December 1 on. */
    private static String weekdays(String startAt, String endAt) {
        String day = '[{"start":"' + startAt + '","end":"' + endAt + '"}]';
        return '{"version":1,"stretches":[{"from":"2026-12-01","to":null,"weeks":[[' + String.join(new List<String>{ day, day, day, day, day, '[]', '[]' }, ',') + ']]}],"days":[]}';
    }

    /** So many people, each with a job at Maple in the morning and one at Birch in the afternoon, joined on December 1: the teachers, Maple's first. */
    private static List<Kvell_Teacher__c> joined(Integer howMany) {
        KvellAccessNow.atInTest = NOW;
        List<Kvell_Teacher__c> teachers = new List<Kvell_Teacher__c>();
        for (String place : new List<String>{ 'Maple', 'Birch' }) {
            for (Integer i = 0; i < howMany; i++) teachers.add(new Kvell_Teacher__c(Center__c = places.get(place), Name = 'Ana Example ' + i, Role__c = 'Lead', Active__c = true, Employee_Number__c = String.valueOf(i + 1)));
        }
        insert teachers;
        List<Kvell_Person_Job__c> rows = new List<Kvell_Person_Job__c>();
        for (Integer i = 0; i < teachers.size(); i++) {
            Integer person = Math.mod(i, howMany);
            String taken = i < howMany ? weekdays('09:00', '12:00') : weekdays('13:00', '15:00');
            Kvell_Person_Job__c row = new Kvell_Person_Job__c(
                Person__c = 'person ' + person, Job__c = String.valueOf(teachers[i].Id), By__c = String.valueOf(people.get('Hana').Id), At__c = LAST_MONTH, Number__c = String.valueOf(person + 1)
            );
            putOn(row, taken);
            rows.add(row);
        }
        past('insert', rows);
        return teachers;
    }

    /** When a job takes someone, and beside it what a record says of it. */
    private static void putOn(Kvell_Person_Job__c row, String taken) {
        row.Taken__c = taken;
        row.Length__c = taken.length();
        row.Stretches__c = KvellTaken.read(taken).mostInALoad();
        row.Version__c = KvellTaken.RULES_VERSION;
    }

    private static Map<String, List<SObject>> noRecords() {
        return new Map<String, List<SObject>>{ 'usualBlocks' => new List<Kvell_Usual_Block__c>(), 'meetings' => new List<Kvell_Meeting__c>() };
    }

    /** What a load of a location from today adds, as Hana, who opens both. */
    private static Map<String, Object> told(String place, Integer days, Date firstDay, Map<String, List<SObject>> records) {
        Map<String, Object> found;
        System.runAs(people.get('Hana')) {
            KvellElsewhere.forget();
            found = KvellElsewhere.toldIn(records, places.get(place), THIS_DAY, THIS_DAY.addDays(days), firstDay, new Set<Id>(places.values()));
        }
        return found;
    }

    private static Map<String, Object> entry(String o, Id id, String op, Map<String, Object> before, Map<String, Object> after) {
        return new Map<String, Object>{ 'o' => o, 'id' => id, 'op' => op, 'name' => 'One', 'before' => before, 'after' => after };
    }

    private static List<Kvell_Person_Job__c> rowsAt(String place) {
        Set<Id> teachers = new Map<Id, Kvell_Teacher__c>([SELECT Id FROM Kvell_Teacher__c WHERE Center__c = :places.get(place)]).keySet();
        List<Kvell_Person_Job__c> found = new List<Kvell_Person_Job__c>();
        for (Kvell_Person_Job__c row : [SELECT Id, Job__c, Taken__c, Length__c, Stretches__c, Version__c, Redo__c, Marks__c, Told__c FROM Kvell_Person_Job__c ORDER BY Id]) if (teachers.contains((Id) row.Job__c)) found.add(row);
        return found;
    }

    /** The record of one teacher's job. */
    private static Kvell_Person_Job__c rowOf(Kvell_Teacher__c teacher) {
        String job = String.valueOf(teacher.Id);
        return [SELECT Id, Job__c, Taken__c, Length__c, Stretches__c, Version__c, Redo__c, Marks__c, Told__c FROM Kvell_Person_Job__c WHERE Job__c = :job];
    }

    /** Fails where something took more than it may, and says what it took: `most` is the number docs/engineering/access-taken.md gives. */
    private static void assertWithin(Integer most, Integer queriesBefore, Integer timeBefore, String what) {
        Integer milliseconds = Limits.getCpuTime() - timeBefore;
        Integer queries = Limits.getQueries() - queriesBefore;
        String used = what + ': queries ' + queries + ' of at most ' + most + ', processor time ' + milliseconds + ', heap ' + Limits.getHeapSize();
        System.debug(LoggingLevel.INFO, used);
        Assert.isTrue(queries <= most, used);
        // Salesforce stops a call at 10,000 of time and 6,000,000 of heap; a change does other work too.
        Assert.isTrue(milliseconds < 4000, used);
        Assert.isTrue(Limits.getHeapSize() < 5500000, used);
    }

    // DATA-75
    @IsTest
    static void aLoadWithAHundredSharedPeople() {
        moveOver();
        joined(MANY);
        Test.startTest();
        KvellAccessStore.movedOver();
        Integer queries = Limits.getQueries();
        Integer startedAt = Limits.getCpuTime();
        Integer heap = Limits.getHeapSize();
        Map<String, Object> found = told('Maple', 62, THIS_DAY.addDays(100), noRecords());
        heap = Limits.getHeapSize() - heap;
        assertWithin(5, queries, startedAt, 'a load of two months and a new year\'s first');
        Test.stopTest();
        Assert.areEqual(new Set<String>{ 'notHere' }, found.keySet(), 'nothing is to be worked out again');
        List<Object> notHere = (List<Object>) found.get('notHere');
        // From Wednesday, December 23 to Tuesday, February 23 there are 45 weekdays; from Friday, April 2 to Monday, May 3, 22.
        Assert.areEqual(MANY * (45 + 22), notHere.size(), 'each weekday of each');
        // What KvellElsewhere.mostTold goes by, with whatever else the load leaves behind.
        Assert.isTrue(heap / notHere.size() <= 300, 'a stretch told takes ' + heap / notHere.size() + ' bytes');
        Assert.areEqual(new Set<String>{ 'teacherId', 'date', 'start', 'end' }, ((Map<String, Object>) notHere[0]).keySet(), 'who, when, and nothing else');
        Assert.areEqual('13:00', ((Map<String, Object>) notHere[0]).get('start'), 'when Birch has them');
    }

    // DATA-76 DATA-79
    @IsTest
    static void aChangeThatMovesAHundredSharedPeople() {
        moveOver();
        joined(MANY);
        update new Kvell_Center__c(Id = places.get('Maple'), Time_Zone__c = 'America/Chicago');
        Test.startTest();
        KvellAccessStore.movedOver();
        KvellElsewhere.forget();
        Integer queries = Limits.getQueries();
        Integer startedAt = Limits.getCpuTime();
        KvellElsewhere.mark(places.get('Maple'), new List<Map<String, Object>>{ entry(
            'Kvell_Center__c', places.get('Maple'), 'update', new Map<String, Object>{ 'Time_Zone__c' => 'America/New_York' }, new Map<String, Object>{ 'Time_Zone__c' => 'America/Chicago' }
        ) });
        assertWithin(6, queries, startedAt, 'a location\'s time zone changed');
        Test.stopTest();
        for (Kvell_Person_Job__c row : rowsAt('Maple')) {
            Assert.areEqual('2026-12-23', row.Redo__c, 'each is to be worked out again from today');
            Assert.areEqual(1, row.Marks__c.intValue(), 'marked once');
            Assert.areEqual('2026-12-23T19:04:00.000Z', row.Told__c, 'the afternoons at Birch are an hour earlier here now');
        }
        for (Kvell_Person_Job__c row : rowsAt('Birch')) {
            Assert.isNull(row.Redo__c, 'nothing of the other\'s is to be worked out');
            Assert.areEqual('2026-12-23T19:04:00.000Z', row.Told__c, 'the mornings are an hour later there now');
        }
    }

    // DATA-76 DATA-79
    @IsTest
    static void aHundredSharedPeoplePlannedOrOutAtOnce() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(MANY);
        List<Kvell_Absence__c> off = new List<Kvell_Absence__c>();
        for (Integer i = 0; i < MANY; i++) off.add(new Kvell_Absence__c(Teacher__c = teachers[i].Id, Date__c = THIS_DAY));
        insert off;
        List<Map<String, Object>> covers = new List<Map<String, Object>>();
        List<Map<String, Object>> daysOff = new List<Map<String, Object>>();
        for (Integer i = 0; i < MANY; i++) {
            Map<String, Object> said = new Map<String, Object>{ 'Teacher__c' => String.valueOf(teachers[i].Id), 'Date__c' => '2026-12-23' };
            covers.add(entry('Kvell_Cover__c', teachers[i].Id, 'create', null, said)); // whose it is and its day are said, so its own id is never asked for
            daysOff.add(entry('Kvell_Absence__c', off[i].Id, 'create', null, said));
        }
        Test.startTest();
        KvellAccessStore.movedOver();
        KvellElsewhere.forget();
        Integer queries = Limits.getQueries();
        Integer startedAt = Limits.getCpuTime();
        KvellElsewhere.mark(places.get('Maple'), covers);
        assertWithin(3, queries, startedAt, 'a hundred covers');
        KvellElsewhere.forget();
        queries = Limits.getQueries();
        startedAt = Limits.getCpuTime();
        KvellElsewhere.mark(places.get('Maple'), daysOff);
        assertWithin(6, queries, startedAt, 'a hundred days out');
        Test.stopTest();
        for (Kvell_Person_Job__c row : rowsAt('Maple')) Assert.areEqual(1, row.Marks__c.intValue(), 'marked by the cover alone');
        for (Kvell_Person_Job__c row : rowsAt('Birch')) Assert.isNotNull(row.Told__c, 'told of the whole day out');
    }

    // DATA-76 DATA-79
    @IsTest
    static void aHundredSharedPeoplesTimesKeptAtOnce() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(MANY);
        List<Kvell_Person_Job__c> marked = rowsAt('Maple');
        for (Kvell_Person_Job__c row : marked) row.Redo__c = '2026-12-23';
        past('update', marked);
        List<Object> taken = new List<Object>();
        for (Integer i = 0; i < MANY; i++) {
            // Half are as they were; half begin an hour later.
            Map<String, Object> one = (Map<String, Object>) JSON.deserializeUntyped(weekdays(Math.mod(i, 2) == 0 ? '09:00' : '10:00', '12:00').replace('2026-12-01', '2026-12-23'));
            one.put('teacherId', String.valueOf(teachers[i].Id));
            taken.add(one);
        }
        Test.startTest();
        KvellAccessStore.movedOver();
        KvellElsewhere.forget();
        Integer queries = Limits.getQueries();
        Integer startedAt = Limits.getCpuTime();
        Assert.isTrue(KvellElsewhere.keep(places.get('Maple'), taken), 'they are kept');
        assertWithin(6, queries, startedAt, 'a hundred people\'s times kept');
        queries = Limits.getQueries();
        startedAt = Limits.getCpuTime();
        Assert.areEqual('2026-12-23T19:04:00.000Z', KvellElsewhere.toldSince(places.get('Birch'), NOW.addMinutes(-1)), 'Birch is told so');
        assertWithin(2, queries, startedAt, 'a look for changes');
        Assert.isNull(KvellElsewhere.toldSince(places.get('Maple'), NOW.addMinutes(-1)), 'and Maple nothing of its own');
        Test.stopTest();
        for (Kvell_Person_Job__c row : rowsAt('Maple')) Assert.isNull(row.Redo__c, 'none is marked any more');
        Integer toldOf = 0;
        for (Kvell_Person_Job__c row : rowsAt('Birch')) if (row.Told__c != null) toldOf++;
        Assert.areEqual(MANY / 2, toldOf, 'told of those whose times are others now, alone');
    }

    /** Times worked out at Maple for each of these people, from today on. */
    private static List<Object> workedOut(List<Kvell_Teacher__c> teachers, String kept, Object mark) {
        List<Object> taken = new List<Object>();
        for (Kvell_Teacher__c t : teachers) {
            if (t.Center__c != places.get('Maple')) continue;
            Map<String, Object> one = (Map<String, Object>) JSON.deserializeUntyped(kept);
            one.put('teacherId', String.valueOf(t.Id));
            one.put('mark', mark);
            taken.add(one);
        }
        return taken;
    }

    /** As it is until August 29, and an hour earlier each morning from August 30, a Monday, on: next school year's usual week, entered now. */
    private static String nextYearToo() {
        String usual = '[{"start":"09:00","end":"12:00"}]';
        String later = '[{"start":"08:00","end":"12:00"}]';
        return '{"version":1,"stretches":[{"from":"2026-12-23","to":"2027-08-29","weeks":[[' + String.join(new List<String>{ usual, usual, usual, usual, usual, '[]', '[]' }, ',')
            + ']]},{"from":"2027-08-30","to":null,"weeks":[[' + String.join(new List<String>{ later, later, later, later, later, '[]', '[]' }, ',') + ']]}],"days":[]}';
    }

    /** `told`: of how many there is room. */
    private static void nextYearKept(String zoneOfMaple, Integer told) {
        moveOver();
        update new Kvell_Center__c(Id = places.get('Maple'), Time_Zone__c = zoneOfMaple);
        List<Kvell_Teacher__c> teachers = joined(MANY);
        List<Kvell_Person_Job__c> marked = rowsAt('Maple');
        for (Kvell_Person_Job__c row : marked) row.Redo__c = '2026-12-23';
        past('update', marked);
        List<Object> taken = workedOut(teachers, nextYearToo(), null);
        Test.startTest();
        KvellAccessStore.movedOver();
        KvellElsewhere.forget();
        Integer queries = Limits.getQueries();
        Integer startedAt = Limits.getCpuTime();
        Assert.isTrue(KvellElsewhere.keep(places.get('Maple'), taken), 'they are kept');
        assertWithin(6, queries, startedAt, 'a hundred people\'s next school year, in ' + zoneOfMaple);
        Test.stopTest();
        Integer toldOf = 0;
        for (Kvell_Person_Job__c row : rowsAt('Birch')) if (row.Told__c != null) toldOf++;
        Assert.areEqual(told, toldOf, 'Birch is told, though nothing is another time before August 30');
    }

    // DATA-79: the longest there is to compare is a change that begins months from now, or one that moves nothing told.
    @IsTest
    static void aHundredSharedPeoplesNextSchoolYear() {
        nextYearKept(KvellTestAccess.ZONE, MANY);
    }

    // DATA-79
    @IsTest
    static void aHundredSharedPeoplesNextSchoolYearInAnotherTimeZone() {
        nextYearKept('America/Chicago', 85); // each stretch counts as two there: 12,000 by 140
    }

    // DATA-76 DATA-79
    @IsTest
    static void aTimeZoneChangedToOneWithTheSameClocks() {
        moveOver();
        joined(MANY);
        update new Kvell_Center__c(Id = places.get('Maple'), Time_Zone__c = 'America/Detroit');
        Test.startTest();
        KvellAccessStore.movedOver();
        KvellElsewhere.forget();
        Integer queries = Limits.getQueries();
        Integer startedAt = Limits.getCpuTime();
        KvellElsewhere.mark(places.get('Maple'), new List<Map<String, Object>>{ entry(
            'Kvell_Center__c', places.get('Maple'), 'update', new Map<String, Object>{ 'Time_Zone__c' => 'America/New_York' }, new Map<String, Object>{ 'Time_Zone__c' => 'America/Detroit' }
        ) });
        assertWithin(6, queries, startedAt, 'a time zone with the same clocks');
        Test.stopTest();
        for (Kvell_Person_Job__c row : rowsAt('Birch')) Assert.isNull(row.Told__c, 'nothing Birch is told is another time');
        for (Kvell_Person_Job__c row : rowsAt('Maple')) Assert.isNull(row.Told__c, 'nor anything Maple is');
    }

    // DATA-76: a change is saved while another browser reads. Its line in the history can be from before that read, so only the mark says it.
    @IsTest
    static void timesWorkedOutBeforeALaterMarkAreNotKept() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(1);
        Id maple = places.get('Maple');
        List<Map<String, Object>> change = new List<Map<String, Object>>{ entry(
            'Kvell_Teacher__c', teachers[0].Id, 'update', new Map<String, Object>{ 'Role__c' => 'Lead' }, new Map<String, Object>{ 'Role__c' => 'Float' }
        ) };
        KvellElsewhere.forget();
        KvellElsewhere.mark(maple, change);
        // This load asks how often it is marked, then reads the records; before it is done the second change is there.
        KvellElsewhere.forget();
        KvellElsewhere.beforeRecords();
        List<Kvell_Person_Job__c> again = rowsAt('Maple');
        Assert.areEqual(1, again[0].Marks__c.intValue(), 'marked once');
        again[0].Marks__c = 2;
        KvellPersonJobs.openInTest = true;
        update again;
        KvellPersonJobs.openInTest = false;
        Map<String, Object> redo;
        System.runAs(people.get('Hana')) {
            redo = (Map<String, Object>) KvellElsewhere.toldIn(noRecords(), maple, THIS_DAY, THIS_DAY.addDays(7), null, new Set<Id>(places.values())).get('redo');
        }
        Assert.areEqual(1, ((Map<String, Object>) ((List<Object>) redo.get('jobs'))[0]).get('mark'), 'the mark its records are sure to be after');
        Test.startTest();
        KvellElsewhere.forget();
        Assert.isFalse(KvellElsewhere.keep(maple, workedOut(teachers, nextYearToo(), 1)), 'of before the second change');
        KvellElsewhere.forget();
        Assert.isFalse(KvellElsewhere.keep(maple, workedOut(teachers, nextYearToo(), null)), 'of nobody knows when');
        Assert.areEqual('2026-12-23', rowsAt('Maple')[0].Redo__c, 'still marked');
        KvellElsewhere.forget();
        Assert.isTrue(KvellElsewhere.keep(maple, workedOut(teachers, nextYearToo(), 2)), 'of after it');
        Kvell_Person_Job__c kept = rowsAt('Maple')[0];
        Assert.isNull(kept.Redo__c, 'nothing waits');
        Assert.areEqual(kept.Taken__c.length(), kept.Length__c.intValue(), 'how long it is, beside it');
        // A change after that, from the same day, marks it once more; and so it does one never worked out, which has no day.
        KvellElsewhere.forget();
        KvellElsewhere.mark(maple, change);
        Assert.areEqual(3, rowsAt('Maple')[0].Marks__c.intValue(), 'once more');
        kept.Taken__c = null;
        kept.Length__c = null;
        kept.Redo__c = null;
        past('update', new List<Kvell_Person_Job__c>{ kept });
        KvellElsewhere.mark(maple, change);
        Test.stopTest();
        Kvell_Person_Job__c never = rowsAt('Maple')[0];
        Assert.areEqual(3, never.Marks__c.intValue(), 'one never worked out too'); // from the 2 just saved back with it
        Assert.isNull(never.Redo__c, 'it is wanted whole already');
    }

    // DATA-75: Salesforce ends a call that holds too much, so what someone at one location makes long is left out, and the other still opens.
    @IsTest
    static void timesTooLongTogetherNeverKeepALocationFromOpening() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(2);
        Kvell_Person_Job__c longest = rowOf(teachers[2]);
        putOn(longest, longTimes('01:00', '2026-12-01'));
        past('update', new List<Kvell_Person_Job__c>{ longest });
        Test.startTest();
        Assert.areEqual(new Set<String>{ String.valueOf(teachers[0].Id), String.valueOf(teachers[1].Id) }, whoseTimes(told('Maple', 7, null, noRecords())), 'with room for all, each is told');
        KvellElsewhere.mostRead = 5000;
        Map<String, Object> found = told('Maple', 7, null, noRecords());
        Assert.areEqual(new Set<String>{ String.valueOf(teachers[1].Id) }, whoseTimes(found), 'the long one is left out, and no other');
        Assert.areEqual(new List<String>{ String.valueOf(teachers[0].Id) }, found.get('mayHaveChanged'), 'which someone who opens both is told');
        Assert.isFalse(found.containsKey('redo'), 'nothing here is to be worked out for it');
        // The same where they are read but would be too many to tell.
        KvellElsewhere.mostRead = 800000;
        KvellElsewhere.mostTold = 200;
        found = told('Maple', 7, null, noRecords());
        Assert.areEqual(new Set<String>{ String.valueOf(teachers[1].Id) }, whoseTimes(found), 'whoever needs the most is left out, as not all fit');
        Assert.areEqual(new List<String>{ String.valueOf(teachers[0].Id) }, found.get('mayHaveChanged'), 'and that is told the same way');
        Test.stopTest();
    }

    /** Afternoons, and so many days with a stretch before dawn too that it is some 60,000 characters. */
    private static String longTimes(String dawn, String firstDay) {
        List<String> days = new List<String>();
        for (Integer i = 0; i < 700; i++) days.add('{"date":"' + String.valueOf(THIS_DAY.addDays(i)).left(10) + '","times":[{"start":"' + dawn + '","end":"02:00"},{"start":"03:00","end":"04:00"}]}');
        return weekdays('13:00', '15:00').replace('2026-12-01', firstDay).replace('"days":[]', '"days":[' + String.join(days, ',') + ']');
    }

    /** This teacher's times, worked out from today on for the mark there is, sent by themselves: whether they are kept. */
    private static Boolean isKept(String place, Kvell_Teacher__c teacher, String taken) {
        Map<String, Object> one = (Map<String, Object>) JSON.deserializeUntyped(taken);
        Kvell_Person_Job__c row = rowOf(teacher);
        one.put('teacherId', String.valueOf(teacher.Id));
        one.put('mark', row.Marks__c == null ? 0 : row.Marks__c.intValue());
        KvellElsewhere.forget();
        return KvellElsewhere.keep(places.get(place), new List<Object>{ one });
    }

    /** Marked from this day again. */
    private static void markAgain(Kvell_Teacher__c teacher, String day) {
        Kvell_Person_Job__c row = rowOf(teacher);
        row.Redo__c = day;
        past('update', new List<Kvell_Person_Job__c>{ row });
    }

    private static void forgetTold(Kvell_Teacher__c teacher) {
        Kvell_Person_Job__c row = rowOf(teacher);
        row.Told__c = null;
        past('update', new List<Kvell_Person_Job__c>{ row });
    }

    /** Fails where Maple hears that something about this teacher changed: in the look for changes, or by a cover refused. */
    private static void assertNotTold(Kvell_Teacher__c atMaple, String what) {
        KvellElsewhere.forget();
        Assert.isNull(rowOf(atMaple).Told__c, what + ': kept as told');
        Assert.isNull(KvellElsewhere.toldSince(places.get('Maple'), NOW.addMinutes(-1)), what + ': the look for changes');
        Assert.isNull(KvellElsewhere.toldOf(new List<Map<String, Object>>{ entry(
            'Kvell_Cover__c', atMaple.Id, 'create', null, new Map<String, Object>{ 'Teacher__c' => String.valueOf(atMaple.Id), 'Date__c' => '2026-12-24' }
        ) }, NOW.addMinutes(-1)), what + ': a cover');
    }

    /** A whole day out, saved and marked. */
    private static void recordOut(Kvell_Teacher__c teacher, String place, Date day) {
        Kvell_Absence__c off = new Kvell_Absence__c(Teacher__c = teacher.Id, Date__c = day);
        insert off;
        KvellElsewhere.forget();
        KvellElsewhere.mark(places.get(place), new List<Map<String, Object>>{ entry(
            'Kvell_Absence__c', off.Id, 'create', null, new Map<String, Object>{ 'Teacher__c' => String.valueOf(teacher.Id), 'Date__c' => String.valueOf(day).left(10) }
        ) });
    }

    // DATA-75 DATA-79: someone who opens Maple alone never learns that anything of Birch's was left out.
    @IsTest
    static void whatWasLeftOutIsNeverSaidToHaveChanged() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(2);
        Kvell_Teacher__c atMaple = teachers[0];
        Kvell_Teacher__c atBirch = teachers[2];
        Kvell_Person_Job__c row = rowOf(atBirch);
        putOn(row, longTimes('01:00', '2026-12-01'));
        row.Redo__c = '2026-12-23';
        past('update', new List<Kvell_Person_Job__c>{ row });
        KvellElsewhere.mostRead = 5000;
        Test.startTest();
        recordOut(atBirch, 'Birch', THIS_DAY.addDays(2));
        assertNotTold(atMaple, 'a day out');
        Assert.isTrue(isKept('Birch', atBirch, longTimes('01:30', '2026-12-23')), 'kept, though too long to be told');
        assertNotTold(atMaple, 'other times, too long still');
        update new Kvell_Center__c(Id = places.get('Birch'), Time_Zone__c = 'America/Chicago');
        KvellElsewhere.forget();
        KvellElsewhere.mark(places.get('Birch'), new List<Map<String, Object>>{ entry(
            'Kvell_Center__c', places.get('Birch'), 'update', new Map<String, Object>{ 'Time_Zone__c' => 'America/New_York' }, new Map<String, Object>{ 'Time_Zone__c' => 'America/Chicago' }
        ) });
        Assert.isNull(rowOf(atMaple).Told__c, 'Birch in another time zone moves nothing told of the one left out');
        Assert.isNotNull(rowOf(teachers[1]).Told__c, 'and what is told of the other');
        // Short enough from now on: Maple is told of her, which is something else than nothing.
        Assert.isTrue(isKept('Birch', atBirch, weekdays('14:00', '15:00').replace('2026-12-01', '2026-12-23')), 'short ones are kept');
        Assert.isNotNull(rowOf(atMaple).Told__c, 'told now');
        Test.stopTest();
        Assert.isTrue(whoseTimes(told('Maple', 7, null, noRecords())).contains(String.valueOf(atMaple.Id)), 'and a load tells it');
    }

    // DATA-75 DATA-79
    @IsTest
    static void whoeverIsLeftOutFromNowOnIsSaidToHaveChangedOnce() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(2);
        markAgain(teachers[2], '2026-12-23');
        KvellElsewhere.mostRead = 5000;
        Test.startTest();
        Assert.isTrue(isKept('Birch', teachers[2], longTimes('01:00', '2026-12-23')), 'kept');
        Assert.isNotNull(rowOf(teachers[0]).Told__c, 'Maple was told of her, and is no longer');
        Assert.isNotNull(rowOf(teachers[2]).Told__c, 'nor is Birch: a person is left out everywhere at once');
        Assert.isNull(rowOf(teachers[1]).Told__c, 'the other\'s are as they were');
        forgetTold(teachers[0]);
        markAgain(teachers[2], '2026-12-23');
        Assert.isTrue(isKept('Birch', teachers[2], longTimes('01:30', '2026-12-23')), 'kept again');
        assertNotTold(teachers[0], 'after that, nothing');
        Test.stopTest();
        Assert.areEqual(new Set<String>{ String.valueOf(teachers[1].Id) }, whoseTimes(told('Maple', 7, null, noRecords())), 'a load tells of the other alone');
    }

    // DATA-75: an ordinary location's people are all told of, however unevenly they need the room.
    @IsTest
    static void whereTheWholeFitsNobodyIsLeftOut() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(2);
        Kvell_Person_Job__c row = rowOf(teachers[2]);
        putOn(row, longTimes('01:00', '2026-12-01'));
        past('update', new List<Kvell_Person_Job__c>{ row });
        Set<String> both = new Set<String>{ String.valueOf(teachers[0].Id), String.valueOf(teachers[1].Id) };
        Integer whole = 0;
        for (String place : new List<String>{ 'Maple', 'Birch' }) for (Kvell_Person_Job__c one : rowsAt(place)) whole += one.Length__c.intValue();
        Integer stretches = rowOf(teachers[2]).Stretches__c.intValue() + rowOf(teachers[3]).Stretches__c.intValue();
        // Hers is nearly all of it, and far over half.
        Assert.isTrue(row.Length__c.intValue() > whole * 0.9, 'hers are ' + row.Length__c + ' characters of ' + whole);
        Test.startTest();
        KvellElsewhere.mostRead = whole;
        KvellElsewhere.mostTold = stretches;
        Map<String, Object> found = told('Maple', 7, null, noRecords());
        Assert.areEqual(both, whoseTimes(found), 'the whole just fits, so each is told of');
        Assert.isFalse(found.containsKey('mayHaveChanged'), 'and nobody was left out');
        KvellElsewhere.mostRead = whole - 1;
        Assert.areEqual(new Set<String>{ String.valueOf(teachers[1].Id) }, whoseTimes(told('Maple', 7, null, noRecords())), 'a character too long: whoever needs the most is left out');
        KvellElsewhere.mostRead = whole;
        KvellElsewhere.mostTold = stretches - 1;
        Assert.areEqual(new Set<String>{ String.valueOf(teachers[1].Id) }, whoseTimes(told('Maple', 7, null, noRecords())), 'a stretch too many: the same');
        Test.stopTest();
    }

    /** A load of Maple, with a hundred people whose other job is at Birch, in this time zone: how many of them it tells of. */
    private static void toldAcross(String zoneOfBirch, Integer told) {
        moveOver();
        update new Kvell_Center__c(Id = places.get('Birch'), Time_Zone__c = zoneOfBirch);
        joined(MANY);
        Test.startTest();
        KvellAccessStore.movedOver();
        Integer queries = Limits.getQueries();
        Integer startedAt = Limits.getCpuTime();
        Map<String, Object> found = told('Maple', 7, null, noRecords());
        assertWithin(5, queries, startedAt, 'a load with Birch in ' + zoneOfBirch);
        Test.stopTest();
        Assert.areEqual(told, whoseTimes(found).size(), 'told of, with Birch in ' + zoneOfBirch);
        Object leftOut = found.get('mayHaveChanged');
        Assert.areEqual(MANY - told, leftOut == null ? 0 : ((List<Object>) leftOut).size(), 'and left out, with Birch in ' + zoneOfBirch);
    }

    // DATA-75: a time zone of another name whose clocks show the same time takes no more room.
    @IsTest
    static void aHundredSharedPeopleBetweenTwoZonesWithTheSameClocks() {
        toldAcross('America/Detroit', MANY);
    }

    // DATA-75
    @IsTest
    static void aHundredSharedPeopleBetweenTwoZonesAnHourApart() {
        toldAcross('America/Chicago', 85); // 12,000 by 140
    }

    // DATA-75: where many need alike, only as many as don't fit are left out.
    @IsTest
    static void onlyTheExcessIsLeftOut() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(10);
        Set<String> firstSeven = new Set<String>();
        for (Integer i = 0; i < 7; i++) firstSeven.add(String.valueOf(teachers[i].Id));
        Integer each = rowOf(teachers[0]).Length__c.intValue() + rowOf(teachers[10]).Length__c.intValue();
        Test.startTest();
        KvellElsewhere.mostTold = 7 * 70 + 30;
        Map<String, Object> found = told('Maple', 7, null, noRecords());
        Assert.areEqual(firstSeven, whoseTimes(found), 'seven of 70 stretches fit in 520');
        Assert.areEqual(3, ((List<Object>) found.get('mayHaveChanged')).size(), 'three don\'t');
        KvellElsewhere.mostTold = 12000;
        KvellElsewhere.mostRead = 7 * each + each / 2;
        Assert.areEqual(firstSeven, whoseTimes(told('Maple', 7, null, noRecords())), 'and so by their length');
        Test.stopTest();
    }

    // DATA-75 DATA-79
    @IsTest
    static void aChangeAtTheEdgeOfTheRoomTellsOnlyOfWhoeverItIsOf() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(10);
        KvellElsewhere.mostTold = 7 * 70 + 30;
        Test.startTest();
        // Left out before and after.
        recordOut(teachers[19], 'Birch', THIS_DAY.addDays(1));
        for (Integer i = 0; i < 10; i++) Assert.isNull(rowOf(teachers[i]).Told__c, 'nobody is told of the last, who is left out');
        // The seventh is the last who fits. One more to count, and the eighth, who needs less now, comes before.
        recordOut(teachers[16], 'Birch', THIS_DAY.addDays(1));
        for (Integer i = 0; i < 10; i++) {
            if (i == 6) Assert.isNotNull(rowOf(teachers[i]).Told__c, 'nothing more is told of the seventh, by a change of their own');
            else Assert.isNull(rowOf(teachers[i]).Told__c, 'and nobody hears of number ' + i);
        }
        Test.stopTest();
        Set<String> found = whoseTimes(told('Maple', 7, null, noRecords()));
        Assert.areEqual(7, found.size(), 'as many as fit');
        Assert.isTrue(found.contains(String.valueOf(teachers[7].Id)) && !found.contains(String.valueOf(teachers[6].Id)), 'the eighth in place of the seventh');
    }

    // DATA-75 DATA-76 DATA-78: Salesforce's own limit, so that the room never fills up with the years.
    @IsTest
    static void nothingIsToldKeptOrCountedOfDaysMoreThanAHundredAgo() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(1);
        // Joined long ago; 100 days before December 23, 2026 is Monday, September 14, and three days more are kept.
        List<Kvell_Person_Job__c> rows = new List<Kvell_Person_Job__c>{ rowOf(teachers[0]), rowOf(teachers[1]) };
        for (Kvell_Person_Job__c row : rows) row.At__c = '2026-06-01T15:00:00.000Z';
        putOn(rows[1], weekdays('13:00', '15:00').replace('2026-12-01', '2026-06-01').replace('"days":[]', '"days":[{"date":"2026-08-03","times":[]},{"date":"2026-09-16","times":[]}]'));
        past('update', rows);
        List<Kvell_Absence__c> off = new List<Kvell_Absence__c>();
        for (Integer i = 0; i < 100; i++) off.add(new Kvell_Absence__c(Teacher__c = teachers[1].Id, Date__c = Date.newInstance(2026, 9, 10).addDays(-i)));
        insert off;
        KvellElsewhere.mostTold = 100;
        Test.startTest();
        Map<String, Object> found;
        System.runAs(people.get('Hana')) {
            KvellElsewhere.forget();
            found = KvellElsewhere.toldIn(noRecords(), places.get('Maple'), Date.newInstance(2026, 8, 31), Date.newInstance(2026, 9, 17), null, new Set<Id>(places.values()));
        }
        List<String> days = new List<String>();
        for (Object one : (List<Object>) found.get('notHere')) days.add((String) ((Map<String, Object>) one).get('date'));
        Assert.areEqual(new List<String>{ '2026-09-14', '2026-09-15', '2026-09-17' }, days, 'none before, and the time out of before isn\'t counted, or there would be no room');
        recordOut(teachers[1], 'Birch', Date.newInstance(2026, 9, 2));
        assertNotTold(teachers[0], 'a day out too long ago');
        markAgain(teachers[1], '2026-12-23');
        Assert.isTrue(isKept('Birch', teachers[1], weekdays('13:00', '15:00').replace('2026-12-01', '2026-12-23')), 'worked out again, the same');
        Kvell_Person_Job__c kept = rowOf(teachers[1]);
        Assert.isTrue(kept.Taken__c.contains('"from":"2026-09-11"') && !kept.Taken__c.contains('2026-08-03') && kept.Taken__c.contains('2026-09-16'), 'what is older went: ' + kept.Taken__c);
        assertNotTold(teachers[0], 'and that is no news');
        // One never worked out is wanted from then on, not from the join.
        Kvell_Person_Job__c never = rowOf(teachers[0]);
        never.Taken__c = null;
        never.Length__c = null;
        never.Stretches__c = null;
        never.Version__c = null;
        past('update', new List<Kvell_Person_Job__c>{ never });
        List<Object> jobs = (List<Object>) ((Map<String, Object>) told('Maple', 7, null, noRecords()).get('redo')).get('jobs');
        Assert.areEqual('2026-09-11', ((Map<String, Object>) jobs[0]).get('from'), 'from the first day kept');
        Test.stopTest();
    }

    /** A whole day out moved from one day to another, saved and marked. */
    private static void moveOut(Kvell_Absence__c off, Date toDay) {
        Map<String, Object> before = new Map<String, Object>{ 'Date__c' => String.valueOf(off.Date__c).left(10) };
        off.Date__c = toDay;
        update off;
        KvellElsewhere.forget();
        KvellElsewhere.mark(places.get('Birch'), new List<Map<String, Object>>{ entry('Kvell_Absence__c', off.Id, 'update', before, new Map<String, Object>{ 'Date__c' => String.valueOf(toDay).left(10) }) });
    }

    // DATA-75 DATA-78 DATA-79: the first day kept and counted is Friday, September 11, and the first told Monday, September 14.
    @IsTest
    static void aDayOutMovedAcrossTheFirstDayKeptIsCountedOnItsOwnSideAlone() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(2);
        Kvell_Teacher__c atMaple = teachers[0];
        List<Kvell_Person_Job__c> rows = new List<Kvell_Person_Job__c>{ rowOf(atMaple), rowOf(teachers[2]) };
        for (Kvell_Person_Job__c row : rows) row.At__c = '2026-06-01T15:00:00.000Z';
        past('update', rows);
        Kvell_Absence__c off = new Kvell_Absence__c(Teacher__c = teachers[2].Id, Date__c = Date.newInstance(2026, 9, 9));
        insert off;
        KvellElsewhere.mostTold = 140; // the two of them just fit, with no time out counted
        Test.startTest();
        moveOut(off, Date.newInstance(2026, 9, 10));
        Assert.isNull(rowOf(atMaple).Told__c, 'counted neither before nor after: she is told of as she was');
        moveOut(off, Date.newInstance(2026, 9, 11));
        Assert.isNotNull(rowOf(atMaple).Told__c, 'counted after and not before: there is no room for her any more');
        Assert.areEqual(new Set<String>{ String.valueOf(teachers[1].Id) }, whoseTimes(told('Maple', 7, null, noRecords())), 'and a load counts it so');
        forgetTold(atMaple);
        moveOut(off, Date.newInstance(2026, 9, 12));
        Assert.isNull(rowOf(atMaple).Told__c, 'counted before and after: left out as she was');
        moveOut(off, Date.newInstance(2026, 9, 10));
        Assert.isNotNull(rowOf(atMaple).Told__c, 'counted before and not after: there is room for her again');
        Assert.areEqual(2, whoseTimes(told('Maple', 7, null, noRecords())).size(), 'and a load tells of both');
        forgetTold(atMaple);
        KvellElsewhere.mostTold = 12000;
        moveOut(off, Date.newInstance(2026, 9, 13));
        Assert.isNull(rowOf(atMaple).Told__c, 'kept, but told to nobody');
        moveOut(off, Date.newInstance(2026, 9, 14));
        Assert.isNotNull(rowOf(atMaple).Told__c, 'the first day told');
        forgetTold(atMaple);
        moveOut(off, Date.newInstance(2026, 9, 13));
        Assert.isNotNull(rowOf(atMaple).Told__c, 'and gone from it');
        Assert.isNull(rowOf(teachers[1]).Told__c, 'nothing of the other');
        Test.stopTest();
    }

    // DATA-76
    @IsTest
    static void aRecordThatDoesntSayHowManyStretchesIsWorkedOutAgain() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(1);
        Kvell_Person_Job__c row = rowOf(teachers[0]);
        row.Stretches__c = null;
        past('update', new List<Kvell_Person_Job__c>{ row });
        Test.startTest();
        List<Object> jobs = (List<Object>) ((Map<String, Object>) told('Maple', 7, null, noRecords()).get('redo')).get('jobs');
        Assert.areEqual('2026-12-23', ((Map<String, Object>) jobs[0]).get('from'), 'from today');
        Assert.isTrue(isKept('Maple', teachers[0], weekdays('09:00', '12:00').replace('2026-12-01', '2026-12-23')), 'kept');
        Assert.isFalse(told('Maple', 7, null, noRecords()).containsKey('redo'), 'nothing waits');
        Test.stopTest();
        Assert.areEqual(70, rowOf(teachers[0]).Stretches__c.intValue(), 'and it says how many');
    }

    // DATA-75 DATA-79: someone else's change takes the whole over the room and back. Whoever drops out and comes back by it isn't said to have changed.
    @IsTest
    static void aWholeThatCrossesTheRoomTellsNobodyOfAnyoneElse() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(2);
        Kvell_Person_Job__c row = rowOf(teachers[2]);
        putOn(row, longTimes('01:00', '2026-12-01'));
        past('update', new List<Kvell_Person_Job__c>{ row });
        Set<String> both = new Set<String>{ String.valueOf(teachers[0].Id), String.valueOf(teachers[1].Id) };
        KvellElsewhere.mostTold = rowOf(teachers[2]).Stretches__c.intValue() + rowOf(teachers[3]).Stretches__c.intValue();
        Test.startTest();
        Assert.areEqual(both, whoseTimes(told('Maple', 7, null, noRecords())), 'the whole fits');
        // The other is out at Birch for an hour of work Maple is told of already: one more to count, and nothing new to tell.
        Kvell_Absence__c off = new Kvell_Absence__c(Teacher__c = teachers[3].Id, Date__c = THIS_DAY.addDays(1), Start_Time__c = Time.newInstance(13, 0, 0, 0), End_Time__c = Time.newInstance(14, 0, 0, 0));
        insert off;
        Map<String, Object> said = new Map<String, Object>{ 'Teacher__c' => String.valueOf(teachers[3].Id), 'Date__c' => '2026-12-24', 'Start_Time__c' => '13:00:00.000Z', 'End_Time__c' => '14:00:00.000Z' };
        KvellElsewhere.forget();
        KvellElsewhere.mark(places.get('Birch'), new List<Map<String, Object>>{ entry('Kvell_Absence__c', off.Id, 'create', null, said) });
        assertNotTold(teachers[0], 'over the room, whoever dropped out');
        assertNotTold(teachers[1], 'over the room, whoever was out');
        Map<String, Object> found = told('Maple', 7, null, noRecords());
        Assert.areEqual(new Set<String>{ String.valueOf(teachers[1].Id) }, whoseTimes(found), 'the one who needs the most dropped out');
        Assert.areEqual(new List<String>{ String.valueOf(teachers[0].Id) }, found.get('mayHaveChanged'), 'which someone who opens both is told');
        delete off;
        KvellElsewhere.forget();
        KvellElsewhere.mark(places.get('Birch'), new List<Map<String, Object>>{ entry('Kvell_Absence__c', off.Id, 'delete', said, null) });
        assertNotTold(teachers[0], 'back under it, whoever came back');
        assertNotTold(teachers[1], 'back under it, whoever was out');
        Assert.areEqual(both, whoseTimes(told('Maple', 7, null, noRecords())), 'and both are told of again');
        // Her own change that takes it over is another matter: Maple was told of her, and is no longer.
        recordOut(teachers[2], 'Birch', THIS_DAY.addDays(1));
        Assert.isNotNull(rowOf(teachers[0]).Told__c, 'what Maple is told of her changed');
        Assert.isNull(rowOf(teachers[1]).Told__c, 'and nothing of the other did');
        Test.stopTest();
    }

    // DATA-75: time out is counted before any is read, so however often someone was recorded out at Birch, Maple opens.
    @IsTest
    static void timeOutTooOftenToReadNeverKeepsALocationFromOpening() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(2);
        List<Kvell_Absence__c> off = new List<Kvell_Absence__c>();
        for (Integer i = 0; i < 150; i++) off.add(new Kvell_Absence__c(Teacher__c = teachers[2].Id, Date__c = THIS_DAY.addDays(2))); // the same one again and again
        insert off;
        KvellElsewhere.mostTold = 200;
        Test.startTest();
        KvellAccessStore.movedOver();
        Integer rows = Limits.getQueryRows();
        Map<String, Object> found = told('Maple', 7, THIS_DAY.addDays(200), noRecords());
        rows = Limits.getQueryRows() - rows;
        Assert.isTrue(rows < 150, 'none of it is read: ' + rows + ' rows');
        Assert.areEqual(new Set<String>{ String.valueOf(teachers[1].Id) }, whoseTimes(found), 'she is left out, and nobody else');
        Assert.areEqual(new List<String>{ String.valueOf(teachers[0].Id) }, found.get('mayHaveChanged'), 'which someone who opens both is told');
        Assert.areEqual(new Set<String>{ String.valueOf(teachers[3].Id) }, whoseTimes(told('Birch', 7, null, noRecords())), 'and so at Birch, where a change would have to read it');
        recordOut(teachers[2], 'Birch', THIS_DAY.addDays(3));
        assertNotTold(teachers[0], 'one more');
        Test.stopTest();
    }

    // DATA-75: the months between the dates asked and a new school year's first are nobody's to read.
    @IsTest
    static void timeOutBetweenTheDatesAskedAndANewYearIsNotRead() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(1);
        List<Kvell_Absence__c> off = new List<Kvell_Absence__c>();
        for (Integer i = 0; i < 100; i++) off.add(new Kvell_Absence__c(Teacher__c = teachers[1].Id, Date__c = THIS_DAY.addDays(20 + i)));
        off.add(new Kvell_Absence__c(Teacher__c = teachers[1].Id, Date__c = THIS_DAY.addDays(2)));
        off.add(new Kvell_Absence__c(Teacher__c = teachers[1].Id, Date__c = THIS_DAY.addDays(200)));
        insert off;
        Test.startTest();
        KvellAccessStore.movedOver();
        Integer rows = Limits.getQueryRows();
        Map<String, Object> found = told('Maple', 7, THIS_DAY.addDays(200), noRecords());
        rows = Limits.getQueryRows() - rows;
        Test.stopTest();
        Assert.isTrue(rows < 100, 'none of those between is read: ' + rows + ' rows');
        Set<String> wholeDays = new Set<String>();
        for (Object raw : (List<Object>) found.get('notHere')) {
            Map<String, Object> one = (Map<String, Object>) raw;
            if (one.get('start') == '00:00' && one.get('end') == '24:00') wholeDays.add((String) one.get('date'));
        }
        Assert.areEqual(new Set<String>{ '2026-12-25', '2027-07-11' }, wholeDays, 'the days out in both are told');
    }

    // DATA-76: what there is no room to read is worked out again too when the rules' answers are of a new version, from the day the load asks.
    @IsTest
    static void timesOfAnOlderVersionThatAreNotReadAreWorkedOutAgain() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(2);
        Kvell_Person_Job__c row = rowOf(teachers[0]);
        putOn(row, row.Taken__c.replace('"version":1', '"version":0'));
        row.Version__c = 0;
        row.Redo__c = '2027-01-05'; // a cover that day marked it, before the new version
        past('update', new List<Kvell_Person_Job__c>{ row });
        KvellElsewhere.mostRead = 500;
        Test.startTest();
        Map<String, Object> found = told('Maple', 7, null, noRecords());
        Assert.isFalse(found.containsKey('notHere'), 'there is room for nobody');
        List<Object> jobs = (List<Object>) ((Map<String, Object>) found.get('redo')).get('jobs');
        Assert.areEqual(1, jobs.size(), 'hers alone is of an older version');
        Assert.areEqual(String.valueOf(teachers[0].Id), ((Map<String, Object>) jobs[0]).get('teacherId'), 'hers');
        Assert.areEqual('2026-12-23', ((Map<String, Object>) jobs[0]).get('from'), 'from today, not only from the day marked');
        Assert.isTrue(isKept('Maple', teachers[0], weekdays('10:00', '12:00').replace('2026-12-01', '2026-12-23')), 'and from that very day it is kept');
        Assert.isFalse(told('Maple', 7, null, noRecords()).containsKey('redo'), 'nothing waits any more');
        Test.stopTest();
        row = rowOf(teachers[0]);
        Assert.areEqual(KvellTaken.RULES_VERSION, row.Version__c.intValue(), 'of this version');
        Assert.isTrue(row.Taken__c.contains('"to":"2026-12-22"'), 'and what was kept of the days before stands');
        Assert.isNull(rowOf(teachers[2]).Told__c, 'Birch, told nothing before or after, hears nothing');
    }

    private static Set<String> whoseTimes(Map<String, Object> told) {
        Set<String> found = new Set<String>();
        for (Object one : (List<Object>) told.get('notHere')) found.add((String) ((Map<String, Object>) one).get('teacherId'));
        return found;
    }

    // DATA-75 DATA-79
    @IsTest
    static void aCenterWithNobodyJoinedIsAskedNothingMore() {
        places = KvellTestAccess.locations();
        List<Map<String, Object>> change = new List<Map<String, Object>>{ entry('Kvell_Room__c', places.get('Maple'), 'update', new Map<String, Object>(), new Map<String, Object>()) };
        KvellAccessStore.movedOver();
        Integer queries = Limits.getQueries();
        KvellElsewhere.forget();
        KvellElsewhere.mark(places.get('Maple'), change);
        Assert.isTrue(KvellElsewhere.toldIn(noRecords(), places.get('Maple'), THIS_DAY, THIS_DAY.addDays(7), null, new Set<Id>(places.values())).isEmpty(), 'nothing is told');
        Assert.isNull(KvellElsewhere.toldSince(places.get('Maple'), NOW), 'nor that anything changed');
        Assert.isNull(KvellElsewhere.toldOf(change, NOW), 'nor of anyone');
        Assert.areEqual(queries, Limits.getQueries(), 'not moved over, nothing is asked');
        moveOver();
        KvellAccessStore.movedOver();
        KvellElsewhere.forget();
        queries = Limits.getQueries();
        KvellElsewhere.mark(places.get('Maple'), change);
        Assert.isTrue(KvellElsewhere.toldIn(noRecords(), places.get('Maple'), THIS_DAY, THIS_DAY.addDays(7), null, new Set<Id>(places.values())).isEmpty(), 'moved over, nothing is told');
        Assert.isNull(KvellElsewhere.toldSince(places.get('Maple'), NOW), 'moved over, nor that anything changed');
        Assert.areEqual(queries + 1, Limits.getQueries(), 'only whether anyone is joined, once');
    }

    // DATA-76: a load leaves out what was over before the dates it is of, and the rules would take it for never there.
    @IsTest
    static void whatWasOverSinceTheDayAskedFromComesWithALoad() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(1);
        List<Kvell_Usual_Block__c> blocks = new List<Kvell_Usual_Block__c>();
        for (Date last : new List<Date>{ THIS_DAY.addDays(-20), THIS_DAY.addDays(-3), THIS_DAY, null }) {
            for (Kvell_Teacher__c t : teachers) blocks.add(new Kvell_Usual_Block__c(Teacher__c = t.Id, Kind__c = 'On Shift', Weekday__c = 'Monday', Start_Time__c = Time.newInstance(9, 0, 0, 0), End_Time__c = Time.newInstance(12, 0, 0, 0), Effective_Until__c = last));
        }
        insert blocks;
        List<Kvell_Person_Job__c> marked = rowsAt('Maple');
        marked[0].Redo__c = '2026-12-14';
        past('update', marked);
        Test.startTest();
        KvellAccessStore.movedOver();
        Integer queries = Limits.getQueries();
        Integer startedAt = Limits.getCpuTime();
        Map<String, List<SObject>> records = noRecords();
        Map<String, Object> found = told('Maple', 7, null, records);
        assertWithin(9, queries, startedAt, 'a load with times to work out again from before it');
        Test.stopTest();
        Map<String, Object> redo = (Map<String, Object>) found.get('redo');
        Assert.areEqual(new List<Object>{ new Map<String, Object>{ 'teacherId' => String.valueOf(teachers[0].Id), 'from' => '2026-12-14', 'mark' => 0 } }, redo.get('jobs'), 'whose, from which day, and by which mark');
        Assert.areEqual(1, records.get('usualBlocks').size(), 'the one over between those days, and nobody else\'s');
        Assert.areEqual(blocks[2].Id, records.get('usualBlocks')[0].Id, 'and that very one');
        // For Birch, which can't be told whose plan it is: only someone who opens both hears that its times may be old.
        Assert.areEqual(new List<String>{ String.valueOf(teachers[1].Id) }, told('Birch', 7, null, noRecords()).get('mayHaveChanged'), 'someone who opens both');
    }

    // DATA-77 DATA-79: a change to a day off that says neither whose it is nor, before it, which day.
    @IsTest
    static void whatAnEntryDoesntSayIsLookedUp() {
        moveOver();
        List<Kvell_Teacher__c> teachers = joined(1);
        Kvell_Absence__c off = new Kvell_Absence__c(Teacher__c = teachers[0].Id, Date__c = THIS_DAY.addDays(5), Start_Time__c = Time.newInstance(14, 0, 0, 0), End_Time__c = Time.newInstance(16, 0, 0, 0));
        insert off;
        Test.startTest();
        KvellElsewhere.forget();
        // It was inside the morning's work, already told; in the afternoon it is news.
        KvellElsewhere.mark(places.get('Maple'), new List<Map<String, Object>>{ entry(
            'Kvell_Absence__c', off.Id, 'update', new Map<String, Object>{ 'Start_Time__c' => '09:00:00.000Z', 'End_Time__c' => '10:00:00.000Z' }, new Map<String, Object>{ 'Start_Time__c' => '14:00:00.000Z', 'End_Time__c' => '16:00:00.000Z' }
        ) });
        Assert.isNotNull(rowsAt('Birch')[0].Told__c, 'Birch is told something else');
        Assert.isNull(rowsAt('Maple')[0].Redo__c, 'a day off is read, never worked out');
        List<Kvell_Person_Job__c> rows = rowsAt('Birch');
        rows[0].Told__c = null;
        past('update', rows);
        off.Start_Time__c = Time.newInstance(9, 0, 0, 0);
        off.End_Time__c = Time.newInstance(11, 0, 0, 0);
        update off;
        KvellElsewhere.forget();
        KvellElsewhere.mark(places.get('Maple'), new List<Map<String, Object>>{ entry(
            'Kvell_Absence__c', off.Id, 'update', new Map<String, Object>{ 'End_Time__c' => '10:00:00.000Z' }, new Map<String, Object>{ 'End_Time__c' => '11:00:00.000Z' }
        ) });
        Test.stopTest();
        Assert.isNull(rowsAt('Birch')[0].Told__c, 'both within the morning\'s work: what Birch is told is as it was');
    }
}
