/**
 * What each location is told of someone who has another job (docs/engineering/access-taken.md): when they can't be there, by a date, a
 * start and an end alone, and never where they are, why, or for how many jobs. When a job takes someone is worked out by the rules in a
 * browser and kept with who is joined (KvellTaken, KvellPersonJobs); this says which times a change marks, gives them out with a load,
 * takes them in when they come, and keeps when a location was last told something else. KvellDoor, KvellController and KvellOnePerson
 * ask it, each once it has asked who may.
 *
 * It reads every job of a person wherever it is, past what whoever is signed in can open, so what it answers holds nothing else of
 * another location. In a center not moved over it asks Salesforce nothing, and where nobody is joined only whether anyone is.
 */
public without sharing class KvellElsewhere {
    /** One person's own plans: they move nobody else. */
    private static final Set<String> PLANS = new Set<String>{ 'Kvell_Cover__c', 'Kvell_Day_Change__c', 'Kvell_Usual_Block__c', 'Kvell_Meeting__c' };
    private static final Set<String> OF_ONE_DAY = new Set<String>{ 'Kvell_Cover__c', 'Kvell_Day_Change__c' };
    /** A change to one of these moves nobody; to anything else, everyone at the location may be moved. */
    private static final Set<String> MOVES_NOBODY = new Set<String>{
        'Kvell_Override__c', 'Kvell_Request__c', 'Kvell_Message__c', 'Kvell_Message_Template__c', 'Kvell_Daily_Count__c', 'Kvell_Calendar_Event__c'
    };
    private static final Integer FIRST_DAY_COVERS = 31; // DATA-43, as KvellController reads them
    /**
     * What one call has room for. Salesforce ends a call that holds more than 6,000,000 bytes, and nothing can catch that, so whatever is kept
     * at one location, another must open: this many characters of kept times, and this many stretches told, each time out counted as one.
     * Where a location's people need more than that together, those who need the least come first (giveRoom). A stretch told is taken to hold 300 bytes at most,
     * so all of them some 3,600,000; KvellElsewhereTest measures it.
     */
    @TestVisible
    private static Integer mostRead = 800000;
    @TestVisible
    private static Integer mostTold = 12000;
    /** How many days back anything is told of, since nobody plans a day gone by. So the room never fills up, also not with the covers of someone who mostly covers. */
    private static final Integer TOLD_BACK = 100;
    private static final Integer MOST_GROUPS = 2000; // Salesforce answers no more counts at once

    /** Whose a plan or a day off is, and its day, as it is now: read when a change to it doesn't say. */
    private class Fact {
        Id teacher;
        Date day;
    }
    /** What the change under way needed so. */
    private static Map<Id, Fact> facts = new Map<Id, Fact>();

    private static Integer oldest; // the first day anything is told of; null until it is asked for

    /** What is asked next is asked of the records as they are by then. */
    public static void forget() {
        oldest = null;
        facts.clear();
        KvellPersonJobs.forget();
    }

    /**
     * For a load, just before it reads a location's records: how often each job is marked by now. A change saved while the load goes on is
     * then either in the records it reads or a mark later than the one it hands out, and never neither (toldIn, keep).
     */
    public static void beforeRecords() {
        KvellPersonJobs.everyJob();
    }

    // ---------- how far back ----------

    /** The first day anything is told of: one day for the whole center, by the clock of no location, so that a load and a change never go by two. */
    private static Integer oldestTold() {
        if (oldest == null) oldest = dayAt(KvellAccessNow.moment(), null) - TOLD_BACK;
        return oldest;
    }

    /** The first day kept, counted and read of: as many days earlier as another time zone may move a time, and one. */
    private static Integer oldestKept() {
        return oldestTold() - 3;
    }

    // ---------- a job, as it stood at one moment ----------

    private class DayOff {
        String teacher;
        Integer day;
        Integer startAt; // null when it has none, in minutes
        Integer endAt;
    }

    /** What a teacher's card and its location say of when a job is there. */
    private class Card {
        String place;
        String zone; // the location's, when Salesforce knows it; else null
        Boolean isActive;
        Integer firstDay;
        Integer inactiveFrom;
    }

    private class Job {
        Kvell_Person_Job__c row;
        Card card;
        String id;
        String place;
        String zone;
        Datetime joinedAt; // null when its record doesn't say
        Integer size; // of what is kept of it, in characters
        Integer stretches; // the most of them one load can tell
        KvellTaken.Kept kept; // null when there is none to read, or it wasn't read
        Boolean isTold = false; // whether there is room for this person (giveRoom): else none of their times are read, and none of their locations is told of any
        List<DayOff> daysOff = new List<DayOff>();
        private Map<String, Integer> joinedOn = new Map<String, Integer>();

        Job(Kvell_Person_Job__c row, Card card) {
            this.row = row;
            this.card = card;
            id = row.Job__c;
            place = card.place;
            zone = card.zone;
            joinedAt = momentIn(row.At__c);
            size = KvellPersonJobs.lengthOf(row);
            stretches = KvellPersonJobs.stretchesOf(row);
        }

        Boolean isActiveOn(Integer day) {
            return card.isActive && !(card.inactiveFrom != null && card.inactiveFrom <= day) && !(card.firstDay != null && card.firstDay > day);
        }

        /** The day it was joined, where it is; null when its record doesn't say. */
        Integer joinedDay() {
            return joinedAt == null ? null : dayAt(joinedAt, zone);
        }

        /** The day, here, from which this and another job are both one person's: nothing before it is ever told. */
        Integer joinedWith(Job other) {
            if (joinedAt == null || other.joinedAt == null) return null;
            if (!joinedOn.containsKey(other.id)) joinedOn.put(other.id, dayAt(joinedAt > other.joinedAt ? joinedAt : other.joinedAt, zone));
            return joinedOn.get(other.id);
        }

        /** The day from which its times are to be worked out, again or at all; null when what is kept stands. Where they aren't read, the record says it. */
        Integer redoFrom() {
            if (joinedAt == null) return null;
            Integer earliestKept = Math.max(joinedDay(), oldestKept());
            if (size == 0 || (isTold && kept == null)) return earliestKept;
            Integer first = null;
            if (String.isNotBlank(row.Redo__c)) {
                first = KvellTaken.dayOf(row.Redo__c);
                if (first == null) first = earliestKept;
            }
            // Nor does it stand where nothing says how much of the room it needs.
            if (row.Stretches__c == null || (isTold ? !kept.isCurrent() : row.Version__c != KvellTaken.RULES_VERSION)) first = earliest(first, dayAt(KvellAccessNow.moment(), zone));
            return first == null ? null : Math.max(first, earliestKept);
        }
    }

    /** The jobs of these records, each person's together; a teacher who isn't there has none. */
    private static Map<String, List<Job>> jobsOf(List<Kvell_Person_Job__c> rows, Map<String, Card> cards) {
        Map<String, List<Job>> found = new Map<String, List<Job>>();
        for (Kvell_Person_Job__c row : rows) {
            if (!cards.containsKey(row.Job__c)) continue;
            if (!found.containsKey(row.Person__c)) found.put(row.Person__c, new List<Job>());
            found.get(row.Person__c).add(new Job(row, cards.get(row.Job__c)));
        }
        return found;
    }

    // ---------- what there is room for ----------

    /** Everyone joined anywhere, as their records say. */
    private static Map<String, List<Job>> everyoneNow() {
        return jobsOf(KvellPersonJobs.everyJob(), cardsNow());
    }

    /**
     * Whom there is room for, of these people as they are on this side of a change. Everyone joined in the center is gone through, whoever
     * needs the least of the room first, and each takes what they need of the room of each of their locations; whoever doesn't fit at one of
     * them is left out at all, and takes nothing. So as many are told of as fit, and no load or change is ever given more than there is room for.
     * It hangs on what is kept, never on the dates asked: so a change knows it as a load does.
     */
    private static void giveRoom(Map<String, List<Job>> side, Map<String, List<Job>> everyone, Map<String, Integer> daysOff) {
        Map<String, List<Job>> all = everyone.clone();
        all.putAll(side);
        Map<Long, List<String>> byNeed = new Map<Long, List<String>>();
        Map<String, Integer> sizes = new Map<String, Integer>();
        Map<String, Map<String, Integer>> stretches = new Map<String, Map<String, Integer>>(); // a person, and what each of their locations may be told
        for (String person : all.keySet()) {
            Integer size = 0;
            for (Job one : all.get(person)) size += one.size;
            sizes.put(person, size);
            stretches.put(person, new Map<String, Integer>());
            Long need = size;
            need *= mostTold; // or of stretches times characters: whichever is the larger part of its room
            for (Job own : all.get(person)) {
                Integer theirs = stretchesAt(own, all.get(person), daysOff);
                stretches.get(person).put(own.place, theirs);
                Long ofStretches = theirs;
                need = Math.max(need, ofStretches * mostRead);
            }
            if (!byNeed.containsKey(need)) byNeed.put(need, new List<String>());
            byNeed.get(need).add(person);
        }
        List<Long> needs = new List<Long>(byNeed.keySet());
        needs.sort();
        Map<String, Integer> sizeAt = new Map<String, Integer>(); // each location, and what is taken of its room
        Map<String, Integer> stretchesTaken = new Map<String, Integer>();
        for (Long need : needs) {
            List<String> alike = byNeed.get(need);
            alike.sort();
            for (String person : alike) {
                Map<String, Integer> places = stretches.get(person);
                Boolean isRoom = true;
                for (String place : places.keySet()) {
                    if (taken(sizeAt, place) + sizes.get(person) > mostRead || taken(stretchesTaken, place) + places.get(place) > mostTold) isRoom = false;
                }
                if (isRoom) {
                    for (String place : places.keySet()) {
                        sizeAt.put(place, taken(sizeAt, place) + sizes.get(person));
                        stretchesTaken.put(place, taken(stretchesTaken, place) + places.get(place));
                    }
                }
                if (side.containsKey(person)) for (Job one : side.get(person)) one.isTold = isRoom;
            }
        }
    }

    private static Integer taken(Map<String, Integer> room, String place) {
        return room.containsKey(place) ? room.get(place) : 0;
    }

    /**
     * How many stretches the location of this job may be told, at the most: those of the others, each twice where the clocks there ever show
     * another time, since midnight here may then fall in it; and with them the time out at this one, which a change here may read.
     */
    private static Integer stretchesAt(Job own, List<Job> theirs, Map<String, Integer> daysOff) {
        Integer found = taken(daysOff, own.id);
        for (Job one : theirs) {
            if (one.id.equals(own.id)) continue;
            found += (one.stretches + taken(daysOff, one.id)) * (own.zone != null && one.zone != null && KvellTaken.clocksDiffer(own.zone, one.zone, oldestKept()) ? 2 : 1);
        }
        return found;
    }

    /**
     * How often everyone joined is recorded out at each of their jobs, on the days anything is kept of and after. A count takes one of the rows
     * Salesforce lets a call read, however many it counts.
     */
    private static Map<String, Integer> countDaysOff() {
        Map<String, Integer> found = new Map<String, Integer>();
        List<String> jobs = new List<String>(KvellPersonJobs.teachersOfJobs().keySet());
        Date since = KvellTaken.dateOf(oldestKept());
        for (Integer startAt = 0; startAt < jobs.size(); startAt += MOST_GROUPS) {
            Set<Id> some = new Set<Id>();
            for (Integer i = startAt; i < Math.min(startAt + MOST_GROUPS, jobs.size()); i++) some.add((Id) jobs[i]);
            for (AggregateResult one : [SELECT Teacher__c teacher, COUNT(Id) times FROM Kvell_Absence__c WHERE Teacher__c IN :some AND Date__c >= :since WITH SYSTEM_MODE GROUP BY Teacher__c]) {
                found.put(String.valueOf(one.get('teacher')), (Integer) one.get('times'));
            }
        }
        return found;
    }

    /** The same, as it was before what these entries say was done. */
    private static Map<String, Integer> countBefore(Map<String, Integer> now, List<Map<String, Object>> touched) {
        Map<String, Integer> found = now.clone();
        for (Map<String, Object> e : touched) {
            if (!'Kvell_Absence__c'.equals(e.get('o'))) continue;
            Integer more = 0;
            Integer was = dayIn(e.get('before'));
            Integer became = dayIn(e.get('after'));
            if ('create'.equals(e.get('op'))) {
                Fact fact = facts.get((Id) e.get('id'));
                if (became == null && fact != null) became = KvellTaken.dayOn(fact.day);
            }
            if (was != null && was >= oldestKept()) more++;
            if (became != null && became >= oldestKept()) more--;
            for (String teacher : teachersOf(e)) found.put(teacher, taken(found, teacher) + more);
        }
        return found;
    }

    /** The day one side of an entry gives time out; null when it doesn't say, since it stayed as it was. */
    private static Integer dayIn(Object said) {
        return said instanceof Map<String, Object> ? KvellTaken.dayOf(((Map<String, Object>) said).get('Date__c')) : null;
    }

    /** The records of whoever's times there is room for, on any of these sides of a change. */
    private static Set<Id> rowsRead(List<Map<String, List<Job>>> sides) {
        Set<Id> found = new Set<Id>();
        for (Map<String, List<Job>> people : sides) for (List<Job> theirs : people.values()) for (Job one : theirs) if (one.isTold && one.size > 0) found.add(one.row.Id);
        return found;
    }

    /** Puts on each side what these records keep, read once, of the days anything is still kept of. */
    private static void giveTimes(Set<Id> rows, List<Map<String, List<Job>>> sides) {
        Map<Id, String> texts = KvellPersonJobs.timesOf(rows);
        Map<Id, KvellTaken.Kept> found = new Map<Id, KvellTaken.Kept>();
        for (Id row : rows) {
            KvellTaken.Kept kept = KvellTaken.read(texts.remove(row));
            found.put(row, kept == null ? null : kept.since(oldestKept()));
        }
        for (Map<String, List<Job>> people : sides) for (List<Job> theirs : people.values()) for (Job one : theirs) one.kept = found.get(one.row.Id);
    }

    /** The jobs whose time out any location is told of (`place`: that one alone), on any of these sides of a change. */
    private static Set<Id> toldElsewhere(List<Map<String, List<Job>>> sides, Id place) {
        Set<Id> found = new Set<Id>();
        for (Map<String, List<Job>> people : sides) {
            for (List<Job> theirs : people.values()) {
                for (Job own : theirs) {
                    if (!own.isTold || (place != null && !own.place.equals((String) place))) continue;
                    for (Job one : theirs) if (!one.id.equals(own.id)) found.add((Id) one.id);
                }
            }
        }
        return found;
    }

    private static void giveDaysOff(Map<String, List<Job>> people, Map<String, DayOff> daysOff) {
        Map<String, Job> jobs = new Map<String, Job>();
        for (List<Job> theirs : people.values()) for (Job one : theirs) jobs.put(one.id, one);
        for (DayOff off : daysOff.values()) if (off.day != null && jobs.containsKey(off.teacher)) jobs.get(off.teacher).daysOff.add(off);
    }

    /** Their time out on these days, by its own id: from one day to another, and from `newFirst`, when there is one, to `newLast`; `lastDay` null is whatever comes after. */
    private static Map<String, DayOff> daysOffOf(Set<Id> teachers, Integer firstDay, Integer lastDay, Integer newFirst, Integer newLast) {
        Map<String, DayOff> found = new Map<String, DayOff>();
        if (teachers.isEmpty()) return found;
        Date since = KvellTaken.dateOf(Math.max(firstDay, oldestKept()));
        Date until = lastDay == null ? Date.newInstance(4000, 12, 31) : KvellTaken.dateOf(lastDay);
        Date newSince = newFirst == null ? since : KvellTaken.dateOf(Math.max(newFirst, oldestKept()));
        Date newUntil = newFirst == null ? until : KvellTaken.dateOf(newLast);
        for (Kvell_Absence__c a : [
            SELECT Id, Teacher__c, Date__c, Start_Time__c, End_Time__c FROM Kvell_Absence__c
            WHERE Teacher__c IN :teachers AND ((Date__c >= :since AND Date__c <= :until) OR (Date__c >= :newSince AND Date__c <= :newUntil)) WITH SYSTEM_MODE
        ]) {
            DayOff off = new DayOff();
            off.teacher = (String) a.Teacher__c;
            off.day = KvellTaken.dayOn(a.Date__c);
            off.startAt = minuteOf(a.Start_Time__c);
            off.endAt = minuteOf(a.End_Time__c);
            found.put((String) a.Id, off);
        }
        return found;
    }

    /** All their time out since the first of them was joined, which is before anything told. */
    private static Map<String, DayOff> daysOffSinceJoined(List<Map<String, List<Job>>> sides) {
        Integer since = null;
        for (Map<String, List<Job>> people : sides) for (List<Job> theirs : people.values()) for (Job one : theirs) since = earliest(since, one.joinedDay());
        return since == null ? new Map<String, DayOff>() : daysOffOf(toldElsewhere(sides, null), since - 3, null, null, null);
    }

    // ---------- when someone can't be at a job ----------

    /**
     * When someone can't be at this job, for work or time out at their others, from one day to another: each day there is any, and its
     * stretches as one list, in this location's own time. None at all where it isn't told.
     */
    private static Map<Integer, List<Integer>> notHereAt(List<Job> theirs, Job own, Integer firstDay, Integer lastDay) {
        Map<Integer, List<Integer>> all = new Map<Integer, List<Integer>>();
        if (!own.isTold) return all;
        for (Job other : theirs) {
            if (other.id.equals(own.id)) continue;
            Integer joinedOn = own.joinedWith(other);
            if (joinedOn == null || joinedOn > lastDay) continue;
            Integer first = Math.max(Math.max(firstDay, joinedOn), oldestTold());
            Boolean isApart = own.zone != null && other.zone != null && !own.zone.equals(other.zone);
            Integer begins = isApart ? first - 2 : first;
            Integer ends = isApart ? lastDay + 2 : lastDay;
            Map<Integer, List<Integer>> found = new Map<Integer, List<Integer>>();
            if (other.kept != null) {
                for (Integer day = begins; day <= ends; day++) {
                    for (Integer one : other.kept.timesOn(day)) {
                        if (isApart) KvellTaken.addAcross(found, day, KvellTaken.startMinute(one), KvellTaken.endMinute(one), other.zone, own.zone);
                        else KvellTaken.add(found, day, one);
                    }
                }
            }
            for (DayOff off : other.daysOff) {
                if (off.day < begins || off.day > ends || !other.isActiveOn(off.day)) continue;
                Integer startAt = off.startAt == null ? 0 : off.startAt;
                Integer endAt = off.endAt == null ? KvellTaken.WHOLE_DAY : off.endAt;
                if (startAt >= endAt) continue;
                // A whole day out is that whole date everywhere.
                if (isApart && (off.startAt != null || off.endAt != null)) KvellTaken.addAcross(found, off.day, off.startAt, off.endAt, other.zone, own.zone);
                else KvellTaken.add(found, off.day, KvellTaken.asOne(startAt, endAt));
            }
            for (Integer day : found.keySet()) {
                if (day < first || day > lastDay) continue;
                if (all.containsKey(day)) all.get(day).addAll(found.get(day));
                else all.put(day, found.get(day));
            }
        }
        for (Integer day : new List<Integer>(all.keySet())) all.put(day, KvellTaken.merged(all.get(day)));
        return all;
    }

    /**
     * What a load of this location adds for its own people with several jobs, each only when there is any: when they can't be here
     * (`notHere`), whose times elsewhere may have changed, for someone who opens all their departments (`mayHaveChanged`; `open` are those
     * they open), and what working out their times here again needs (`redo`, DATA-76). With `firstDay`, a new school year's covers are read too, so their days are.
     * `records` are those the load read: what they leave out as over before `fromDate`, and working their times out needs, is put in.
     * Of whoever there is no room for nothing is told, and only `mayHaveChanged` says so.
     */
    public static Map<String, Object> toldIn(Map<String, List<SObject>> records, Id place, Date fromDate, Date toDate, Date firstDay, Set<Id> open) {
        Map<String, Object> added = new Map<String, Object>();
        Set<String> people = new Set<String>();
        for (Kvell_Person_Job__c row : joinedAt(place)) people.add(row.Person__c);
        if (people.isEmpty()) return added;
        List<Kvell_Person_Job__c> rows = new List<Kvell_Person_Job__c>(); // as they were before the records were read
        for (Kvell_Person_Job__c row : KvellPersonJobs.everyJob()) if (people.contains(row.Person__c)) rows.add(row);
        Map<String, List<Job>> jobs = jobsOf(rows, cardsNow());
        List<Map<String, List<Job>>> asTheyAre = new List<Map<String, List<Job>>>{ jobs };
        giveRoom(jobs, everyoneNow(), countDaysOff());
        giveTimes(rowsRead(asTheyAre), asTheyAre);
        Integer first = KvellTaken.dayOn(fromDate);
        Integer last = KvellTaken.dayOn(toDate);
        Integer newFirst = KvellTaken.dayOn(firstDay);
        Integer newLast = firstDay == null ? null : newFirst + FIRST_DAY_COVERS;
        // The two stretches of days and no day between them.
        giveDaysOff(jobs, daysOffOf(toldElsewhere(asTheyAre, place), first - 2, last + 2, newFirst == null ? null : newFirst - 2, newLast == null ? null : newLast + 2));
        List<Object> notHere = new List<Object>();
        List<String> mayHaveChanged = new List<String>();
        List<Object> toRedo = new List<Object>();
        Map<Id, Integer> redoFrom = new Map<Id, Integer>();
        for (List<Job> theirs : jobs.values()) {
            for (Job own : theirs) {
                if (!own.place.equals((String) place)) continue;
                addTo(notHere, own.id, notHereAt(theirs, own, first, last), first, last);
                if (newFirst != null) {
                    Map<Integer, List<Integer>> later = notHereAt(theirs, own, newFirst, newLast);
                    for (Integer told : new List<Integer>(later.keySet())) if (told >= first && told <= last) later.remove(told);
                    addTo(notHere, own.id, later, newFirst, newLast);
                }
                Boolean opensAll = true;
                Boolean isInDoubt = !own.isTold;
                for (Job one : theirs) {
                    if (!open.contains((Id) one.place)) opensAll = false;
                    if (!one.id.equals(own.id) && one.redoFrom() != null) isInDoubt = true;
                }
                if (opensAll && isInDoubt) mayHaveChanged.add(own.id);
                Integer day = own.redoFrom();
                if (day == null) continue;
                redoFrom.put((Id) own.id, day);
                toRedo.add(new Map<String, Object>{ 'teacherId' => own.id, 'from' => KvellTaken.dayText(day), 'mark' => KvellPersonJobs.marksOf(own.row) });
            }
        }
        if (!notHere.isEmpty()) added.put('notHere', notHere);
        if (!mayHaveChanged.isEmpty()) added.put('mayHaveChanged', mayHaveChanged);
        if (!toRedo.isEmpty()) {
            added.put('redo', new Map<String, Object>{ 'jobs' => toRedo, 'covers' => coversOf(redoFrom), 'dayChanges' => dayChangesOf(redoFrom) });
            if (earliestDay(redoFrom) < fromDate) addOver(records, redoFrom.keySet(), earliestDay(redoFrom), fromDate);
        }
        return added;
    }

    private static void addTo(List<Object> notHere, String teacher, Map<Integer, List<Integer>> days, Integer firstDay, Integer lastDay) {
        for (Integer day = firstDay; day <= lastDay; day++) {
            if (!days.containsKey(day)) continue;
            for (Integer one : days.get(day)) {
                notHere.add(new Map<String, Object>{ 'teacherId' => teacher, 'date' => KvellTaken.dayText(day), 'start' => KvellTaken.startOf(one), 'end' => KvellTaken.endOf(one) });
            }
        }
    }

    // This location's own, of the teachers whose times are to be worked out again, as a load reads them: as whoever is signed in.
    private static List<Kvell_Cover__c> coversOf(Map<Id, Integer> redoFrom) {
        Set<Id> teachers = redoFrom.keySet();
        Date since = earliestDay(redoFrom);
        List<Kvell_Cover__c> found = new List<Kvell_Cover__c>();
        for (Kvell_Cover__c c : [
            SELECT Id, Teacher__c, Room__c, Program__c, Date__c, Start_Time__c, End_Time__c, Stands_In_For__c FROM Kvell_Cover__c
            WHERE Teacher__c IN :teachers AND Date__c >= :since WITH USER_MODE ORDER BY Id
        ]) if (KvellTaken.dayOn(c.Date__c) >= redoFrom.get(c.Teacher__c)) found.add(c);
        return found;
    }

    private static List<Kvell_Day_Change__c> dayChangesOf(Map<Id, Integer> redoFrom) {
        Set<Id> teachers = redoFrom.keySet();
        Date since = earliestDay(redoFrom);
        List<Kvell_Day_Change__c> found = new List<Kvell_Day_Change__c>();
        for (Kvell_Day_Change__c d : [
            SELECT Id, Teacher__c, Date__c, Kind__c, Usual_Start_Time__c, Usual_End_Time__c, Start_Time__c, End_Time__c, Switch_Key__c FROM Kvell_Day_Change__c
            WHERE Teacher__c IN :teachers AND Date__c >= :since WITH USER_MODE ORDER BY Id
        ]) if (KvellTaken.dayOn(d.Date__c) >= redoFrom.get(d.Teacher__c)) found.add(d);
        return found;
    }

    /** What repeats and was over between these two days: a load leaves it out, and the rules would take it for never there. */
    private static void addOver(Map<String, List<SObject>> records, Set<Id> teachers, Date since, Date until) {
        for (Kvell_Usual_Block__c b : [
            SELECT Id, Teacher__c, Kind__c, Room__c, Weekday__c, Start_Time__c, End_Time__c, Effective_From__c, Effective_Until__c, Repeats__c, Dates__c, Weeks__c
            FROM Kvell_Usual_Block__c WHERE Teacher__c IN :teachers AND Effective_Until__c >= :since AND Effective_Until__c < :until WITH USER_MODE ORDER BY Id
        ]) records.get('usualBlocks').add(b);
        for (Kvell_Meeting__c m : [
            SELECT Id, Teacher__c, Label__c, Meeting_Key__c, Repeats__c, Weekday__c, Dates__c, Weeks__c, Start_Time__c, End_Time__c, Effective_From__c, Effective_Until__c
            FROM Kvell_Meeting__c WHERE Teacher__c IN :teachers AND Effective_Until__c >= :since AND Effective_Until__c < :until WITH USER_MODE ORDER BY Id
        ]) records.get('meetings').add(m);
    }

    private static Date earliestDay(Map<Id, Integer> days) {
        Integer first = null;
        for (Integer day : days.values()) first = earliest(first, day);
        return KvellTaken.dateOf(first);
    }

    // ---------- when a location was last told something else (DATA-79) ----------

    /** When what this location is told of its people last changed, if it did after `since`; else null. */
    public static String toldSince(Id place, Datetime since) {
        Datetime last = null;
        List<Kvell_Person_Job__c> own = joinedAt(place);
        Map<String, Datetime> told = own.isEmpty() ? null : toldTimes();
        for (Kvell_Person_Job__c row : own) last = latest(last, told.get(row.Job__c));
        return last != null && last > since ? KvellAccessNow.written(last) : null;
    }

    /** Whom this change plans though their times elsewhere changed after `seen`, by name; null when there is nobody. */
    public static String toldOf(List<Map<String, Object>> touched, Datetime seen) {
        List<Map<String, Object>> planned = new List<Map<String, Object>>();
        for (Map<String, Object> e : touched) if (PLANS.contains((String) e.get('o')) && !'delete'.equals(e.get('op'))) planned.add(e);
        if (planned.isEmpty() || KvellPersonJobs.everyJob().isEmpty() || !KvellPersonJobs.areReadable()) return null;
        findFacts(planned);
        Map<String, Datetime> told = toldTimes();
        for (Map<String, Object> e : planned) {
            for (String teacher : teachersOf(e)) if (told.get(teacher) != null && told.get(teacher) > seen) return KvellPersonJobs.teachersOfJobs().get(teacher).Name;
        }
        return null;
    }

    /** For each job, when what its location is told of its person last changed: what it was told, or a job of theirs joined. */
    private static Map<String, Datetime> toldTimes() {
        Map<String, Datetime> joined = new Map<String, Datetime>(); // a person, and when the last of their jobs was joined
        for (Kvell_Person_Job__c row : KvellPersonJobs.everyJob()) joined.put(row.Person__c, latest(joined.get(row.Person__c), momentIn(row.At__c)));
        Map<String, Datetime> found = new Map<String, Datetime>();
        for (Kvell_Person_Job__c row : KvellPersonJobs.everyJob()) found.put(row.Job__c, latest(joined.get(row.Person__c), momentIn(row.Told__c)));
        return found;
    }

    // ---------- what a change marks (DATA-76, DATA-77) ----------

    /**
     * In the same save as a change at this location, once its records are saved: which jobs here are to be worked out again and from which
     * day (everyone joined here when in doubt), and which of these people's other locations are told something else now.
     */
    public static void mark(Id here, List<Map<String, Object>> touched) {
        List<Map<String, Object>> moving = new List<Map<String, Object>>();
        for (Map<String, Object> e : touched) if (!MOVES_NOBODY.contains((String) e.get('o')) && !isDetailsAlone(e)) moving.add(e);
        if (moving.isEmpty()) return;
        Map<String, Kvell_Person_Job__c> own = new Map<String, Kvell_Person_Job__c>();
        for (Kvell_Person_Job__c row : joinedAt(here)) own.put(row.Job__c, row);
        if (own.isEmpty()) return;
        findFacts(moving);

        Integer nowDay = null;
        for (String job : own.keySet()) nowDay = dayAt(KvellAccessNow.moment(), KvellTaken.zoneIn(KvellPersonJobs.teachersOfJobs().get(job).Center__r.Time_Zone__c));
        Map<String, Integer> redo = new Map<String, Integer>(); // a job, and the earliest day a change to it touches
        Map<String, List<Integer>> days = new Map<String, List<Integer>>(); // a person, and the days what is told of them may differ on
        Set<String> jobsMoved = new Set<String>(); // whose own first or last day here changed, which every day off of theirs hangs on
        Boolean isZoneChanged = false;
        for (Map<String, Object> e : moving) {
            String o = (String) e.get('o');
            Boolean isDayOff = 'Kvell_Absence__c'.equals(o);
            Set<String> theirs = whose(e, own.keySet());
            if (theirs.isEmpty()) continue;
            Fact fact = facts.get((Id) e.get('id'));
            List<Integer> dates = datesIn(e);
            if ((isDayOff || OF_ONE_DAY.contains(o)) && fact != null && fact.day != null) dates.add(KvellTaken.dayOn(fact.day));
            if (isDayOff) {
                for (String job : theirs) {
                    String person = own.get(job).Person__c;
                    if (!days.containsKey(person)) days.put(person, new List<Integer>());
                    days.get(person).addAll(dates);
                }
                continue; // when a job takes them is worked out without days off
            }
            if ('Kvell_Teacher__c'.equals(o) && (alters(e, 'Active__c') || alters(e, 'Inactive_From__c') || alters(e, 'First_Day__c'))) jobsMoved.addAll(theirs);
            if ('Kvell_Center__c'.equals(o) && alters(e, 'Time_Zone__c')) isZoneChanged = true;
            if (!OF_ONE_DAY.contains(o) || dates.isEmpty()) dates.add(nowDay);
            Integer first = null;
            for (Integer day : dates) first = earliest(first, day);
            for (String job : theirs) redo.put(job, earliest(first, redo.get(job)));
        }

        Set<String> people = days.keySet().clone();
        for (String job : own.keySet()) if (isZoneChanged || jobsMoved.contains(job)) people.add(own.get(job).Person__c);
        if (people.isEmpty() && redo.isEmpty()) return; // it is about people with one job
        // Held, so that times coming in at this moment, or a change at their other location, wait for this one, and it for them.
        List<Kvell_Person_Job__c> rows = KvellPersonJobs.hold(people, redo.keySet());
        Map<Id, Kvell_Person_Job__c> changed = new Map<Id, Kvell_Person_Job__c>();
        for (Kvell_Person_Job__c row : rows) {
            Integer first = redo.get(row.Job__c);
            if (first == null) continue;
            // Said each time, also where it is to be worked out from that day already: what a browser is working out now is of before this change.
            changeTo(row.Id, changed).Marks__c = KvellPersonJobs.marksOf(row) + 1;
            if (KvellPersonJobs.lengthOf(row) == 0) continue; // not worked out once yet: it is to be, whole
            Integer already = KvellTaken.dayOf(row.Redo__c);
            if (String.isNotBlank(row.Redo__c) && (already == null || already <= first)) continue;
            changeTo(row.Id, changed).Redo__c = KvellTaken.dayText(first);
        }
        if (!people.isEmpty()) tellOfChange(here, touched, rows, people, days, jobsMoved, isZoneChanged, changed);
        KvellPersonJobs.keep(changed.values());
    }

    /**
     * The locations of these people told now, each only where what it is told isn't what it was before the change: the others, and this one where
     * its own time zone moved, since its list moved with its clock.
     */
    private static void tellOfChange(Id here, List<Map<String, Object>> touched, List<Kvell_Person_Job__c> rows, Set<String> people, Map<String, List<Integer>> days, Set<String> jobsMoved, Boolean isZoneChanged, Map<Id, Kvell_Person_Job__c> changed) {
        List<Kvell_Person_Job__c> theirs = new List<Kvell_Person_Job__c>();
        for (Kvell_Person_Job__c row : rows) if (people.contains(row.Person__c)) theirs.add(row);
        Map<String, List<Job>> now = jobsOf(theirs, cardsNow());
        Map<String, List<Job>> had = jobsOf(theirs, cardsBefore(touched));
        List<Map<String, List<Job>>> sides = new List<Map<String, List<Job>>>{ now, had };
        Map<String, List<Job>> everyone = everyoneNow();
        Map<String, Integer> counts = countDaysOff();
        giveRoom(now, everyone, counts);
        giveRoom(had, everyone, countBefore(counts, touched));
        giveTimes(rowsRead(sides), sides);
        Map<String, DayOff> daysOff = daysOffSinceJoined(sides);
        giveDaysOff(now, daysOff);
        giveDaysOff(had, daysOffBefore(daysOff, touched));
        for (String person : now.keySet()) {
            List<Long> windows = new List<Long>();
            Job moved = null;
            if (days.containsKey(person)) for (Integer day : days.get(person)) windows.add(around(day));
            for (Job one : now.get(person)) {
                if (!one.place.equals((String) here)) continue;
                if (jobsMoved.contains(one.id)) for (DayOff off : one.daysOff) windows.add(around(off.day));
                if (isZoneChanged && one.joinedAt != null) moved = one;
            }
            tell(now.get(person), had.get(person), joined(windows), here, changed);
            if (moved != null) tellByClocks(now.get(person), had.get(person), moved, changed);
        }
    }

    /** What is changed of this record, and nothing else of it. */
    private static Kvell_Person_Job__c changeTo(Id row, Map<Id, Kvell_Person_Job__c> changed) {
        if (!changed.containsKey(row)) changed.put(row, KvellPersonJobs.sayingNothing(row));
        return changed.get(row);
    }

    /**
     * `Told` for each of this person's jobs where what its location is told of any of these days differs. The one at `butNot`, where the change
     * was, is told only of others, which the change left as they were; but any may be told of them only now, or no longer, and that is every day's.
     */
    private static void tell(List<Job> now, List<Job> had, List<List<Integer>> stretches, Id butNot, Map<Id, Kvell_Person_Job__c> changed) {
        for (Job own : now) {
            Job was = jobIn(had, own.id);
            if (was == null || own.joinedAt == null || (!own.isTold && !was.isTold)) continue;
            Boolean isAsBefore = own.isTold == was.isTold;
            if (isAsBefore && own.place.equals((String) butNot)) continue;
            if (differs(now, own, had, was, isAsBefore ? stretches : joined(daysOf(now, had, own.joinedDay())))) changeTo(own.row.Id, changed).Told__c = KvellAccessNow.at();
        }
    }

    /**
     * The same where the location of one of the jobs, `moved`, has another time zone now. What it tells each other location is on another time
     * there, and so is what each tells it. Another time zone moves nothing but when a job takes someone, or they are out; and of those days only
     * the ones on which the clocks of the two zones aren't as far from the other location's are compared, which is none but where the clocks
     * change when the two show the same time.
     */
    private static void tellByClocks(List<Job> now, List<Job> had, Job moved, Map<Id, Kvell_Person_Job__c> changed) {
        String zoneBefore = jobIn(had, moved.id).zone;
        List<List<Integer>> every = joined(daysOf(now, had, moved.joinedDay()));
        for (Job other : now) {
            if (other.id.equals(moved.id)) continue;
            tellByClocksOf(moved, other, now, had, every, moved.zone, zoneBefore, other.zone, changed);
            tellByClocksOf(other, moved, now, had, every, moved.zone, zoneBefore, other.zone, changed);
        }
    }

    /** The same, of what one of the two jobs tells the location of the other, `own`. */
    private static void tellByClocksOf(Job telling, Job own, List<Job> now, List<Job> had, List<List<Integer>> every, String zone, String zoneBefore, String otherZone, Map<Id, Kvell_Person_Job__c> changed) {
        Job was = jobIn(had, own.id);
        // Told of them only now, or no longer: tell has compared every day.
        if (!own.isTold || !was.isTold || (changed.containsKey(own.row.Id) && changed.get(own.row.Id).Told__c != null)) return;
        List<Long> takes = widened(KvellTaken.differing(telling.kept, null));
        for (DayOff off : telling.daysOff) takes.add(around(off.day));
        for (List<Integer> stretch : inBoth(every, joined(takes))) {
            for (Integer block = stretch[0] / 28; block * 28 <= stretch[1]; block++) {
                List<Integer> days = KvellTaken.toldApart(block, zone, zoneBefore, otherZone);
                if (days == null) continue;
                Integer first = Math.max(days[0], stretch[0]);
                Integer last = Math.min(days[1], stretch[1]);
                if (first > last || isSame(notHereAt(now, own, first, last), notHereAt(had, was, first, last))) continue;
                changeTo(own.row.Id, changed).Told__c = KvellAccessNow.at();
                return;
            }
        }
    }

    private static Job jobIn(List<Job> jobs, String id) {
        for (Job one : jobs) if (one.id.equals(id)) return one;
        return null;
    }

    private static Boolean differs(List<Job> now, Job own, List<Job> had, Job was, List<List<Integer>> stretches) {
        for (List<Integer> stretch : stretches) {
            // Four weeks at a time, since most that differ do so at once.
            for (Integer first = stretch[0]; first <= stretch[1]; first += 28) {
                Integer last = Math.min(first + 27, stretch[1]);
                if (!isSame(notHereAt(now, own, first, last), notHereAt(had, was, first, last))) return true;
            }
        }
        return false;
    }

    private static Boolean isSame(Map<Integer, List<Integer>> one, Map<Integer, List<Integer>> other) {
        if (one.size() != other.size()) return false;
        for (Integer day : one.keySet()) if (!other.containsKey(day) || !one.get(day).equals(other.get(day))) return false;
        return true;
    }

    /**
     * Every day from one on that what is told of someone may differ on: the days named, and from each day their weeks begin, until weeks of
     * any two cycles have met and the clocks have changed both ways. After that they repeat.
     */
    private static List<Long> daysOf(List<Job> now, List<Job> had, Integer since) {
        Integer firstDay = Math.max(since, oldestTold());
        List<Long> windows = new List<Long>{ onward(firstDay) };
        for (List<Job> theirs : new List<List<Job>>{ now, had }) {
            for (Job one : theirs) {
                if (one.kept != null) {
                    for (Integer day : one.kept.begins()) if (day > firstDay) windows.add(onward(day));
                    for (Integer day : one.kept.singleDays()) if (day >= firstDay) windows.add(around(day));
                }
                for (DayOff off : one.daysOff) if (off.day >= firstDay) windows.add(around(off.day));
            }
        }
        return windows;
    }

    // Days from one to another as one whole number, so that sorting them puts them in order.
    private static final Long APART = 10000000L;
    private static final Integer NO_LAST = 5000000; // later than any day there is

    private static Long onward(Integer day) {
        return (day - 2) * APART + day + 28 * 14 + 25; // fifteen times four weeks
    }

    /** Runs of days, each [first, last], the last null for on and on, with the days another time zone may move them to. */
    private static List<Long> widened(List<List<Integer>> runs) {
        List<Long> found = new List<Long>();
        for (List<Integer> run : runs) found.add((Math.max(run[0], 2) - 2) * APART + (run[1] == null ? NO_LAST : Math.max(run[1], 2) + 2));
        return found;
    }

    /** The days in both of two lists of runs, each as joined gives them. */
    private static List<List<Integer>> inBoth(List<List<Integer>> one, List<List<Integer>> other) {
        List<List<Integer>> found = new List<List<Integer>>();
        Integer i = 0;
        Integer j = 0;
        while (i < one.size() && j < other.size()) {
            Integer first = Math.max(one[i][0], other[j][0]);
            Integer last = Math.min(one[i][1], other[j][1]);
            if (first <= last) found.add(new List<Integer>{ first, last });
            if (one[i][1] < other[j][1]) i++;
            else j++;
        }
        return found;
    }

    /** A day, with the days another time zone may move it to. */
    private static Long around(Integer day) {
        Integer known = Math.max(day, 2); // nobody was joined before 1970
        return (known - 2) * APART + known + 2;
    }

    /** These days, each once: [first, last] of each run of them, in order. */
    private static List<List<Integer>> joined(List<Long> windows) {
        List<List<Integer>> found = new List<List<Integer>>();
        List<Long> sorted = windows.clone();
        sorted.sort();
        for (Long window : sorted) {
            Integer first = (window / APART).intValue();
            Integer last = Math.mod(window, APART).intValue();
            if (!found.isEmpty() && first <= found[found.size() - 1][1] + 1) found[found.size() - 1][1] = Math.max(found[found.size() - 1][1], last);
            else found.add(new List<Integer>{ first, last });
        }
        return found;
    }

    // ---------- times worked out again (DATA-76) ----------

    /**
     * The times of jobs marked here, as a browser worked them out, kept from the day each was asked from: false when any of them can't be,
     * and then none may be. KvellDoor asks, with these records held, that nothing here changed since they were worked out.
     */
    public static Boolean keep(Id here, Object taken) {
        List<Object> given = taken instanceof List<Object> ? (List<Object>) taken : new List<Object>();
        Map<String, Kvell_Person_Job__c> own = new Map<String, Kvell_Person_Job__c>();
        for (Kvell_Person_Job__c row : joinedAt(here)) own.put(row.Job__c, row);
        Map<String, KvellTaken.Kept> made = new Map<String, KvellTaken.Kept>();
        Map<String, Object> marks = new Map<String, Object>(); // the mark each was worked out for
        Set<String> people = new Set<String>();
        for (Object raw : given) {
            Object job = raw instanceof Map<String, Object> ? ((Map<String, Object>) raw).get('teacherId') : null;
            if (!(job instanceof String) || !own.containsKey((String) job) || made.containsKey((String) job)) return false;
            KvellTaken.Kept kept = KvellTaken.made(raw);
            if (kept == null || !kept.isCurrent()) return false;
            made.put((String) job, kept);
            marks.put((String) job, ((Map<String, Object>) raw).get('mark'));
            people.add(own.get((String) job).Person__c);
        }
        if (made.isEmpty()) return false;

        List<Kvell_Person_Job__c> rows = KvellPersonJobs.hold(people, new Set<String>());
        Map<String, Card> cards = cardsNow();
        Map<String, List<Job>> had = jobsOf(rows, cards);
        Map<String, List<Job>> now = jobsOf(rows, cards);
        List<Map<String, List<Job>>> sides = new List<Map<String, List<Job>>>{ now, had };
        Map<String, List<Job>> everyone = everyoneNow();
        Map<String, Integer> counts = countDaysOff();
        giveRoom(had, everyone, counts);
        // Read: what these are put on, and the person's other jobs, unless they alone are more than there is room for, before this and after.
        Set<Id> read = new Set<Id>();
        Integer size = 0;
        for (List<Job> theirs : had.values()) {
            Integer others = 0;
            for (Job one : theirs) if (!made.containsKey(one.id)) others += one.size;
            for (Job one : theirs) {
                if (one.size == 0 || (others > mostRead && !made.containsKey(one.id))) continue;
                read.add(one.row.Id);
                size += one.size;
            }
        }
        if (size > mostRead && made.size() > 1) return false; // sent again person by person, there is room for each
        giveTimes(read, sides);
        Map<Id, Kvell_Person_Job__c> changed = new Map<Id, Kvell_Person_Job__c>();
        Map<String, List<List<Integer>>> news = new Map<String, List<List<Integer>>>(); // people, and the days what is kept of them differs on
        for (String person : now.keySet()) {
            for (Job one : now.get(person)) {
                KvellTaken.Kept coming = made.remove(one.id);
                if (coming == null) continue;
                Job was = jobIn(had.get(person), one.id);
                // Marked again since the records it was worked out from: they may be of before that change.
                if (was.redoFrom() != coming.firstDay() || !isMark(marks.get(one.id), KvellPersonJobs.marksOf(one.row))) return false;
                one.kept = KvellTaken.putOn(was.kept, coming);
                Kvell_Person_Job__c change = changeTo(one.row.Id, changed);
                change.Taken__c = one.kept.toText();
                change.Length__c = change.Taken__c.length();
                change.Stretches__c = one.kept.mostInALoad();
                change.Version__c = KvellTaken.RULES_VERSION;
                change.Redo__c = null;
                one.size = change.Taken__c.length();
                one.stretches = one.kept.mostInALoad();
                news.put(person, KvellTaken.differing(was.kept, one.kept));
            }
        }
        if (!made.isEmpty()) return false; // taken apart since
        giveRoom(now, everyone, counts);
        // Whoever's times are as they were, and told where they were, is no news.
        for (String person : new List<String>(now.keySet())) {
            if (!news.get(person).isEmpty() || !isToldAsBefore(now.get(person), had.get(person))) continue;
            now.remove(person);
            had.remove(person);
        }
        Map<String, DayOff> daysOff = daysOffSinceJoined(sides);
        giveDaysOff(had, daysOff);
        giveDaysOff(now, daysOff);
        for (String person : now.keySet()) {
            List<List<Integer>> runs = news.get(person);
            List<List<Integer>> stretches = runs.isEmpty() ? runs : inBoth(joined(daysOf(now.get(person), had.get(person), firstOf(runs))), joined(widened(runs)));
            tell(now.get(person), had.get(person), stretches, here, changed);
        }
        KvellPersonJobs.keep(changed.values());
        return true;
    }

    /** Whether each location of this person is told of the others, or not, as it was. */
    private static Boolean isToldAsBefore(List<Job> now, List<Job> had) {
        for (Job one : now) if (one.isTold != jobIn(had, one.id).isTold) return false;
        return true;
    }

    /** Whether what a browser sent back is this mark; one never marked by a change needs none said. */
    private static Boolean isMark(Object sent, Integer mark) {
        return sent == null ? mark == 0 : sent instanceof Integer && (Integer) sent == mark;
    }

    private static Integer firstOf(List<List<Integer>> runs) {
        Integer first = null;
        for (List<Integer> run : runs) first = earliest(first, run[0]);
        return first;
    }

    /** Just before this job is taken apart from two others or more: their locations are told, where what they were told of it goes. */
    public static void leaving(Kvell_Person_Job__c own) {
        List<Kvell_Person_Job__c> rows = KvellPersonJobs.hold(new Set<String>{ own.Person__c }, new Set<String>());
        List<Kvell_Person_Job__c> staying = new List<Kvell_Person_Job__c>();
        for (Kvell_Person_Job__c row : rows) if (row.Id != own.Id) staying.add(row);
        Map<String, Card> cards = cardsNow();
        Map<String, List<Job>> had = jobsOf(rows, cards);
        Map<String, List<Job>> now = jobsOf(staying, cards);
        Job gone = had.isEmpty() ? null : jobIn(had.get(own.Person__c), own.Job__c);
        if (gone == null || gone.joinedAt == null || now.isEmpty()) return;
        List<Map<String, List<Job>>> sides = new List<Map<String, List<Job>>>{ now, had };
        Map<String, List<Job>> everyone = everyoneNow();
        Map<String, Integer> counts = countDaysOff();
        giveRoom(had, everyone, counts);
        giveRoom(now, everyone, counts);
        giveTimes(rowsRead(sides), sides);
        Map<String, DayOff> daysOff = daysOffSinceJoined(sides);
        giveDaysOff(had, daysOff);
        giveDaysOff(now, daysOff);
        Map<Id, Kvell_Person_Job__c> changed = new Map<Id, Kvell_Person_Job__c>();
        tell(now.get(own.Person__c), had.get(own.Person__c), joined(daysOf(now.get(own.Person__c), had.get(own.Person__c), gone.joinedDay())), null, changed);
        KvellPersonJobs.keep(changed.values());
    }

    // ---------- what a change says of itself, and how things were before it ----------

    /** The records of this location's own jobs; none when who is joined can't be read, or for no location. */
    private static List<Kvell_Person_Job__c> joinedAt(Id place) {
        List<Kvell_Person_Job__c> found = new List<Kvell_Person_Job__c>();
        if (place == null || KvellPersonJobs.everyJob().isEmpty() || !KvellPersonJobs.areReadable()) return found;
        Map<String, Kvell_Teacher__c> teachers = KvellPersonJobs.teachersOfJobs();
        for (Kvell_Person_Job__c row : KvellPersonJobs.everyJob()) if (teachers.get(row.Job__c).Center__c == place) found.add(row);
        return found;
    }

    /** Those of these jobs an entry of a change is about: a teacher's own, whoever a plan or a day off is of, else all of them. */
    private static Set<String> whose(Map<String, Object> e, Set<String> jobs) {
        String o = (String) e.get('o');
        Set<String> named = new Set<String>();
        if ('Kvell_Teacher__c'.equals(o)) named.add(String.valueOf(e.get('id')));
        else if ('Kvell_Absence__c'.equals(o) || PLANS.contains(o)) named = teachersOf(e);
        Set<String> found = new Set<String>();
        for (String job : jobs) if (named.isEmpty() || named.contains(job)) found.add(job);
        return found;
    }

    /** The teachers whose own a plan or a day off is, before the change and after it. */
    private static Set<String> teachersOf(Map<String, Object> e) {
        Set<String> found = new Set<String>();
        for (Object side : new List<Object>{ e.get('before'), e.get('after') }) {
            Object teacher = side instanceof Map<String, Object> ? ((Map<String, Object>) side).get('Teacher__c') : null;
            if (teacher != null) found.add(String.valueOf(teacher));
        }
        Fact fact = facts.get((Id) e.get('id'));
        if (fact != null && fact.teacher != null) found.add((String) fact.teacher);
        return found;
    }

    /** Whose each plan and day off in these is, and its day, where the entry doesn't say: one query for each kind there is of them. */
    private static void findFacts(List<Map<String, Object>> touched) {
        Map<String, Set<Id>> asked = new Map<String, Set<Id>>();
        for (Map<String, Object> e : touched) {
            String o = (String) e.get('o');
            Boolean hasDay = OF_ONE_DAY.contains(o) || 'Kvell_Absence__c'.equals(o);
            if ((!PLANS.contains(o) && !hasDay) || 'delete'.equals(e.get('op'))) continue;
            Object after = e.get('after');
            Map<String, Object> said = after instanceof Map<String, Object> ? (Map<String, Object>) after : new Map<String, Object>();
            if ((said.get('Teacher__c') != null && (!hasDay || said.get('Date__c') != null)) || facts.containsKey((Id) e.get('id'))) continue;
            if (!asked.containsKey(o)) asked.put(o, new Set<Id>());
            asked.get(o).add((Id) e.get('id'));
        }
        for (String o : asked.keySet()) {
            Boolean hasDay = OF_ONE_DAY.contains(o) || 'Kvell_Absence__c'.equals(o);
            for (SObject r : Database.queryWithBinds(
                'SELECT Id, Teacher__c' + (hasDay ? ', Date__c' : '') + ' FROM ' + o + ' WHERE Id IN :ids', new Map<String, Object>{ 'ids' => asked.get(o) }, AccessLevel.SYSTEM_MODE
            )) {
                Fact fact = new Fact();
                fact.teacher = (Id) r.get('Teacher__c');
                if (hasDay) fact.day = (Date) r.get('Date__c');
                facts.put(r.Id, fact);
            }
        }
    }

    /** Every date in what an entry says a record was and is. */
    private static List<Integer> datesIn(Map<String, Object> e) {
        List<Integer> found = new List<Integer>();
        for (Object side : new List<Object>{ e.get('before'), e.get('after') }) {
            if (!(side instanceof Map<String, Object>)) continue;
            for (Object value : ((Map<String, Object>) side).values()) if (value instanceof String) found.addAll(KvellTaken.daysIn((String) value));
        }
        return found;
    }

    /** Whether an entry says a teacher's ID number was changed and nothing else, or says nothing at all: neither moves anyone. */
    private static Boolean isDetailsAlone(Map<String, Object> e) {
        if (!'Kvell_Teacher__c'.equals(e.get('o'))) return false;
        for (Object side : new List<Object>{ e.get('before'), e.get('after') }) {
            if (!(side instanceof Map<String, Object>)) continue;
            for (String field : ((Map<String, Object>) side).keySet()) if (!KvellPersonJobs.DETAILS.containsKey(field)) return false;
        }
        return true;
    }

    private static Boolean alters(Map<String, Object> e, String field) {
        Object before = e.get('before') instanceof Map<String, Object> ? ((Map<String, Object>) e.get('before')).get(field) : null;
        Object after = e.get('after') instanceof Map<String, Object> ? ((Map<String, Object>) e.get('after')).get(field) : null;
        if (before == null || after == null) return before != after;
        return !String.valueOf(before).equals(String.valueOf(after));
    }

    /** What the cards of the teachers joined say now, by id. */
    private static Map<String, Card> cardsNow() {
        Map<String, Card> found = new Map<String, Card>();
        for (Kvell_Teacher__c t : KvellPersonJobs.teachersOfJobs().values()) {
            Card card = new Card();
            card.place = (String) t.Center__c;
            card.zone = KvellTaken.zoneIn(t.Center__r.Time_Zone__c);
            card.isActive = t.Active__c == true;
            card.firstDay = KvellTaken.dayOn(t.First_Day__c);
            card.inactiveFrom = KvellTaken.dayOn(t.Inactive_From__c);
            found.put((String) t.Id, card);
        }
        return found;
    }

    /** The same, as they were before what these entries say was done to them and to their location. */
    private static Map<String, Card> cardsBefore(List<Map<String, Object>> touched) {
        Map<String, Card> found = cardsNow();
        for (Integer i = touched.size() - 1; i >= 0; i--) { // the last undone first
            if (!(touched[i].get('before') instanceof Map<String, Object>)) continue;
            Map<String, Object> before = (Map<String, Object>) touched[i].get('before');
            String id = String.valueOf(touched[i].get('id'));
            if ('Kvell_Center__c'.equals(touched[i].get('o')) && before.containsKey('Time_Zone__c')) {
                for (Card one : found.values()) if (id.equals(one.place)) one.zone = KvellTaken.zoneIn((String) before.get('Time_Zone__c'));
            }
            if (!'Kvell_Teacher__c'.equals(touched[i].get('o')) || !found.containsKey(id)) continue;
            Card card = found.get(id);
            if (before.containsKey('Active__c')) card.isActive = before.get('Active__c') == true;
            if (before.containsKey('First_Day__c')) card.firstDay = KvellTaken.dayOf(before.get('First_Day__c'));
            if (before.containsKey('Inactive_From__c')) card.inactiveFrom = KvellTaken.dayOf(before.get('Inactive_From__c'));
        }
        return found;
    }

    /** Their days off, as they were before what these entries say was done. */
    private static Map<String, DayOff> daysOffBefore(Map<String, DayOff> now, List<Map<String, Object>> touched) {
        Map<String, DayOff> found = now.clone();
        for (Integer i = touched.size() - 1; i >= 0; i--) {
            if (!'Kvell_Absence__c'.equals(touched[i].get('o'))) continue;
            String id = String.valueOf(touched[i].get('id'));
            if ('create'.equals(touched[i].get('op'))) {
                found.remove(id);
                continue;
            }
            if (!(touched[i].get('before') instanceof Map<String, Object>)) continue;
            Map<String, Object> before = (Map<String, Object>) touched[i].get('before');
            DayOff was = new DayOff();
            DayOff off = found.get(id);
            if (off != null) {
                was.teacher = off.teacher;
                was.day = off.day;
                was.startAt = off.startAt;
                was.endAt = off.endAt;
            } else if (facts.containsKey((Id) id)) {
                was.teacher = (String) facts.get((Id) id).teacher; // on a day too long ago to have been read
                was.day = KvellTaken.dayOn(facts.get((Id) id).day);
            }
            if (before.containsKey('Teacher__c')) was.teacher = String.valueOf(before.get('Teacher__c'));
            if (before.containsKey('Date__c')) was.day = KvellTaken.dayOf(before.get('Date__c'));
            if (before.containsKey('Start_Time__c')) was.startAt = minuteIn(before.get('Start_Time__c'));
            if (before.containsKey('End_Time__c')) was.endAt = minuteIn(before.get('End_Time__c'));
            found.put(id, was);
        }
        return found;
    }

    // ---------- small things ----------

    private static Integer earliest(Integer one, Integer other) {
        return one == null ? other : other == null ? one : Math.min(one, other);
    }

    private static Datetime latest(Datetime one, Datetime other) {
        return one == null ? other : other == null || one > other ? one : other;
    }

    private static Integer dayAt(Datetime moment, String zone) {
        return KvellTaken.dayOf(moment.format('yyyy-MM-dd', zone == null ? 'GMT' : zone));
    }

    /** A moment as KvellAccessNow writes one; null for anything else. */
    private static Datetime momentIn(String text) {
        if (text == null || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z', text)) return null;
        try {
            Datetime moment = (Datetime) JSON.deserialize('"' + text + '"', Datetime.class);
            return text.equals(KvellAccessNow.written(moment)) ? moment : null;
        } catch (Exception e) {
            return null;
        }
    }

    private static Integer minuteOf(Time t) {
        return t == null ? null : t.hour() * 60 + t.minute();
    }

    /** A time as the history keeps it ("09:30:00.000Z"), in minutes; null for none. */
    private static Integer minuteIn(Object value) {
        String text = value == null ? '' : String.valueOf(value);
        return text.length() < 5 ? null : Integer.valueOf(text.substring(0, 2)) * 60 + Integer.valueOf(text.substring(3, 5));
    }
}
