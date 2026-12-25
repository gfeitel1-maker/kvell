/**
 * Where a center moved over to People and access keeps which teachers, each a job in a department, are one person
 * (docs/engineering/access-one-person.md): a Kvell_Person_Job__c for each job of someone who has several. No permission set gives anyone
 * a right to one, so this class alone reads and saves them, in system mode and without sharing. It decides nothing about who may
 * know or change them, and answers past what whoever is signed in can open: whoever asks here must never say what it answered, but to
 * someone who opens every department of theirs (areAllOpen, isOpenEverywhere).
 *
 * They are read once, by one query, and by none in a center not moved over, where nobody is joined. What was read is kept until forget(): a
 * change forgets it as it begins, and asks only once it holds what everyone who joins or takes apart holds (the access lock), or
 * what they wait for next (the teacher, then the ID numbers' record). When each job takes them can be long, so it is read apart, for
 * those KvellElsewhere asks about alone, never more of it than one call has room for, and held first where it is to be changed.
 */
public without sharing class KvellPersonJobs {
    @TestVisible
    private static final String NOT_BY_HAND = 'Only Kvell itself says which jobs are one person\'s. Nothing was saved.';

    /** Every one there is, without when its job takes them, those saved first being first; null until they are read. */
    private static List<Kvell_Person_Job__c> held;
    /** Each teacher they name, by id; null until they are looked up. */
    private static Map<String, Kvell_Teacher__c> teachers;
    /** The departments whoever is signed in opens; null until they are asked. */
    private static Set<String> open;
    /** True only while this class writes, so the trigger lets that through. */
    private static Boolean saving = false;
    /** Lets a test, and nothing else, past the trigger (KvellTestAccess.past); it counts only while a test runs. Nothing here sets it. */
    @TestVisible
    private static Boolean openInTest = false;
    /**
     * The most one call reads of when jobs take people, in characters. Salesforce ends a call that holds 6,000,000 bytes, and nothing
     * can catch that: so one location's times, however long someone there made them, never keep another from opening.
     */
    @TestVisible
    private static Integer mostRead = 800000;

    /** What is asked next is asked of them as they are saved by then. */
    public static void forget() {
        held = null;
        teachers = null;
        open = null;
    }

    private static List<Kvell_Person_Job__c> all() {
        if (held == null) {
            held = new List<Kvell_Person_Job__c>();
            if (KvellAccessStore.movedOver()) held = [SELECT Id, Person__c, Job__c, By__c, At__c, Number__c, Before__c, Redo__c, Told__c, Marks__c, Length__c FROM Kvell_Person_Job__c WITH SYSTEM_MODE ORDER BY At__c, Id];
        }
        return held;
    }

    // ---------- what they say ----------

    /**
     * Every record of whoever has this job, its own among them; none when it is their only one. It answers where the rest can't be read
     * too: what a job is kept from (its number changed, its details erased) doesn't end because another record is torn.
     */
    public static List<Kvell_Person_Job__c> withJob(String job) {
        Kvell_Person_Job__c own = null;
        for (Kvell_Person_Job__c one : all()) if (job != null && job.equals(one.Job__c)) own = one;
        if (own == null) return new List<Kvell_Person_Job__c>();
        if (String.isBlank(own.Person__c)) return new List<Kvell_Person_Job__c>{ own };
        List<Kvell_Person_Job__c> theirs = new List<Kvell_Person_Job__c>();
        for (Kvell_Person_Job__c one : all()) if (own.Person__c.equals(one.Person__c)) theirs.add(one);
        return theirs;
    }

    /** Whether this teacher is one of several jobs of one person. */
    public static Boolean isJoined(Id teacher) {
        return !withJob((String) teacher).isEmpty();
    }

    /** Whether any of this person's jobs was joined, or joined anew, after that moment. */
    public static Boolean isJoinedSince(Id teacher, Datetime moment) {
        String at = KvellAccessNow.written(moment);
        for (Kvell_Person_Job__c one : withJob((String) teacher)) if (one.At__c.compareTo(at) > 0) return true;
        return false;
    }

    /** Whose this job was before the others it was joined with became someone else's too, and since when: { Person, At }, the oldest first; none where that can't be read. */
    private static List<Map<String, Object>> whoseBefore(Kvell_Person_Job__c row) {
        List<Map<String, Object>> found = new List<Map<String, Object>>();
        if (String.isBlank(row.Before__c)) return found;
        Object kept;
        try {
            kept = JSON.deserializeUntyped(row.Before__c);
        } catch (Exception e) {
            return found;
        }
        if (!(kept instanceof List<Object>)) return found;
        for (Object one : (List<Object>) kept) {
            if (!(one instanceof Map<String, Object>)) continue;
            String person = KvellMay.idOf(((Map<String, Object>) one).get('Person'));
            String at = KvellMay.idOf(((Map<String, Object>) one).get('At'));
            if (person != null && at != null) found.add(new Map<String, Object>{ 'Person' => person, 'At' => at });
        }
        return found;
    }

    /** When these two jobs of one person were first joined with each other, whoever else came to be joined with both since. */
    public static String firstJoined(Kvell_Person_Job__c one, Kvell_Person_Job__c other) {
        Map<String, String> others = new Map<String, String>(); // whose the other was -> since when, the first time
        List<Map<String, Object>> theirs = whoseBefore(other);
        theirs.add(new Map<String, Object>{ 'Person' => other.Person__c, 'At' => other.At__c });
        for (Map<String, Object> was : theirs) if (!others.containsKey((String) was.get('Person'))) others.put((String) was.get('Person'), (String) was.get('At'));
        List<Map<String, Object>> own = whoseBefore(one);
        own.add(new Map<String, Object>{ 'Person' => one.Person__c, 'At' => one.At__c });
        for (Map<String, Object> was : own) {
            String at = others.get((String) was.get('Person'));
            if (at != null) return at.compareTo((String) was.get('At')) > 0 ? at : (String) was.get('At');
        }
        return one.At__c; // never: they are one person's now
    }

    /** Every teacher who is the same person as this one, itself among them; itself alone when nobody is joined with it. */
    public static List<Id> sameAs(Id teacher) {
        List<Id> found = new List<Id>();
        for (Kvell_Person_Job__c one : withJob((String) teacher)) {
            Id job = KvellAccessNow.idIn(one.Job__c);
            if (job != null) found.add(job);
        }
        return found.isEmpty() ? new List<Id>{ teacher } : found;
    }

    /** Whether these are the ids of every job of this person's, no more and no fewer, in any order; whatever else they are, they are only compared. */
    public static Boolean areJobsOf(Id teacher, List<Object> named) {
        List<Kvell_Person_Job__c> theirs = withJob((String) teacher);
        for (Kvell_Person_Job__c one : theirs) if (!named.contains(one.Job__c)) return false;
        return named.size() == theirs.size();
    }

    /** Whether any teacher at this location is one of several jobs of one person: nothing is asked of the teachers while nobody is. */
    public static Boolean isAnyoneJoinedAt(Id location) {
        return !all().isEmpty() && departmentsOfJobs().values().contains((String) location);
    }

    /**
     * Whether they can be believed, all of them or none: each says all it should and is a teacher there, no job is there twice, and
     * everyone has several jobs, each in a department of its own. While they can't be, nobody is joined or taken apart, or said to be joined.
     */
    public static Boolean areReadable() {
        if (all().isEmpty()) return true;
        Map<String, String> found = departmentsOfJobs();
        Set<String> jobs = new Set<String>();
        Map<String, Set<String>> places = new Map<String, Set<String>>(); // person -> the departments they have a job in
        for (Kvell_Person_Job__c one : all()) {
            if (String.isBlank(one.Person__c) || String.isBlank(one.Job__c) || String.isBlank(one.By__c) || String.isBlank(one.At__c) || String.isBlank(one.Number__c)) return false;
            if (found.get(one.Job__c) == null || !jobs.add(one.Job__c)) return false;
            if (!places.containsKey(one.Person__c)) places.put(one.Person__c, new Set<String>());
            if (!places.get(one.Person__c).add(found.get(one.Job__c))) return false;
        }
        for (Set<String> theirs : places.values()) if (theirs.size() < 2) return false;
        return true;
    }

    /** The department of each teacher they name, by the teacher's id; one that isn't there is left out. */
    public static Map<String, String> departmentsOfJobs() {
        Map<String, String> departments = new Map<String, String>();
        for (Kvell_Teacher__c t : teachersOfJobs().values()) departments.put((String) t.Id, (String) t.Center__c);
        return departments;
    }

    // ---------- who may be told of them (DATA-70), or change someone at every job (DATA-81) ----------

    /** Whether whoever is signed in opens every one of these departments today, by the access question and in Salesforce. */
    public static Boolean areAllOpen(Set<String> departments) {
        if (open == null) {
            Set<String> found = new Set<String>();
            try {
                for (Kvell_Center__c c : KvellLocations.all()) found.add((String) c.Id);
            } catch (Exception e) {
                if (!KvellAnswers.isAccess(e)) throw e;
                // No Kvell Admin: they open none.
            }
            open = found;
        }
        return open.containsAll(departments);
    }

    /**
     * Whether whoever is signed in may change this person at every job of theirs: it is their only one, or who is joined can be read and
     * they open the department of each.
     */
    public static Boolean isOpenEverywhere(Id teacher) {
        return !isJoined(teacher) || (areReadable() && isEachOpen(teacher));
    }

    /** Whether whoever is signed in opens the department of every job of this person's that is known, whether or not the rest can be read. */
    public static Boolean isEachOpen(Id teacher) {
        Map<String, String> departments = departmentsOfJobs();
        Set<String> places = new Set<String>();
        for (Kvell_Person_Job__c one : withJob((String) teacher)) places.add(departments.get(one.Job__c));
        return areAllOpen(places);
    }

    // ---------- what is the person's, and so one at every job (DATA-81) ----------

    /** What a history's line calls each, in its order. */
    public static final Map<String, String> DETAILS = new Map<String, String>{
        'Name' => 'name', 'Email__c' => 'email', 'Mobile__c' => 'mobile', 'Employee_Number__c' => 'ID number'
    };

    /** Which of them this record of a history's line changed: a card sends those it leaves as they were, too. */
    public static List<String> changedDetails(Map<String, Object> entry) {
        List<String> changed = new List<String>();
        if (!'Kvell_Teacher__c'.equals(entry.get('o')) || !'update'.equals(entry.get('op'))) return changed;
        for (String field : DETAILS.keySet()) if (!isAlike(valueOf(entry.get('before'), field), valueOf(entry.get('after'), field))) changed.add(field);
        return changed;
    }

    private static Object valueOf(Object values, String field) {
        return values instanceof Map<String, Object> ? ((Map<String, Object>) values).get(field) : null;
    }

    /** Whether two values of one of them are the same, spaces at either end left out, and letter case not. */
    public static Boolean isAlike(Object one, Object other) {
        String a = KvellIdNumbers.tidy(one);
        String b = KvellIdNumbers.tidy(other);
        return a == null ? b == null : a.equals(b);
    }

    /** "name", "name and email", "name, email and mobile": what these fields are called. */
    public static String called(List<String> fields) {
        List<String> words = new List<String>();
        for (String field : fields) words.add(DETAILS.get(field));
        if (words.size() < 2) return String.join(words, '');
        String last = words.remove(words.size() - 1);
        return String.join(words, ', ') + ' and ' + last;
    }

    // ---------- what KvellElsewhere asks ----------

    /** Every one there is, but for when each job takes them. */
    public static List<Kvell_Person_Job__c> everyJob() {
        return all().clone();
    }

    /** Each teacher they name, by id, with the person's details and what says when they work there and in which time zone; one that isn't there is left out. */
    public static Map<String, Kvell_Teacher__c> teachersOfJobs() {
        if (teachers == null) {
            Set<Id> named = new Set<Id>();
            for (Kvell_Person_Job__c one : all()) {
                Id job = KvellAccessNow.idIn(one.Job__c);
                if (job != null) named.add(job);
            }
            teachers = new Map<String, Kvell_Teacher__c>();
            for (Kvell_Teacher__c t : [SELECT Id, Name, Center__c, Center__r.Time_Zone__c, Active__c, First_Day__c, Inactive_From__c, Email__c, Mobile__c, Employee_Number__c FROM Kvell_Teacher__c WHERE Id IN :named WITH SYSTEM_MODE]) teachers.put((String) t.Id, t);
        }
        return teachers;
    }

    /** Every record of these people with when its job takes them, or without where there is no room for it (isUnread). */
    public static List<Kvell_Person_Job__c> whole(Set<String> people) {
        List<Kvell_Person_Job__c> theirs = new List<Kvell_Person_Job__c>();
        for (Kvell_Person_Job__c one : all()) if (people.contains(one.Person__c)) theirs.add(one.clone(true));
        readTimes(theirs);
        return theirs;
    }

    /** Every record of these people, as whole gives them, and of these jobs, without when they take anyone; all as saved by now, and held until this change ends. */
    public static List<Kvell_Person_Job__c> hold(Set<String> people, Set<String> jobs) {
        List<Kvell_Person_Job__c> rows = [SELECT Id, Person__c, Job__c, By__c, At__c, Number__c, Redo__c, Told__c, Marks__c, Length__c FROM Kvell_Person_Job__c WHERE Person__c IN :people OR Job__c IN :jobs WITH SYSTEM_MODE FOR UPDATE];
        List<Kvell_Person_Job__c> theirs = new List<Kvell_Person_Job__c>();
        for (Kvell_Person_Job__c one : rows) if (people.contains(one.Person__c)) theirs.add(one);
        readTimes(theirs);
        return rows;
    }

    /** Puts on these when their jobs take them: the shortest first, while all of it together is no more than one call reads. */
    private static void readTimes(List<Kvell_Person_Job__c> rows) {
        if (rows.isEmpty()) return;
        Map<Integer, List<Id>> byLength = new Map<Integer, List<Id>>();
        for (Kvell_Person_Job__c one : rows) {
            Integer size = lengthOf(one);
            if (!byLength.containsKey(size)) byLength.put(size, new List<Id>());
            byLength.get(size).add(one.Id);
        }
        List<Integer> sizes = new List<Integer>(byLength.keySet());
        sizes.sort();
        Set<Id> chosen = new Set<Id>();
        Integer room = mostRead;
        for (Integer size : sizes) {
            for (Id one : byLength.get(size)) {
                room -= size;
                if (room >= 0) chosen.add(one);
            }
        }
        Map<Id, Kvell_Person_Job__c> found = new Map<Id, Kvell_Person_Job__c>([SELECT Id, Taken__c FROM Kvell_Person_Job__c WHERE Id IN :chosen WITH SYSTEM_MODE]);
        for (Kvell_Person_Job__c one : rows) one.Taken__c = found.containsKey(one.Id) ? found.get(one.Id).Taken__c : null;
    }

    /** How long what is kept of when this job takes them is; 0 when it was never worked out. */
    public static Integer lengthOf(Kvell_Person_Job__c row) {
        return row.Length__c == null ? 0 : row.Length__c.intValue();
    }

    /** Whether this one, of whole's or hold's, has times that there was no room to read. */
    public static Boolean isUnread(Kvell_Person_Job__c row) {
        return lengthOf(row) > 0 && String.isBlank(row.Taken__c);
    }

    /** How many times a change marked when this job takes them, so a browser's answer to an earlier mark is known for one. */
    public static Integer marksOf(Kvell_Person_Job__c row) {
        return row.Marks__c == null ? 0 : row.Marks__c.intValue();
    }

    /** This record with nothing said yet, for what is to be changed of it to be put on it, then kept. */
    public static Kvell_Person_Job__c sayingNothing(Id row) {
        return new Kvell_Person_Job__c(Id = row);
    }

    /** Saves what these say of when a job takes someone, of records held already. */
    public static void keep(List<Kvell_Person_Job__c> changed) {
        if (changed.isEmpty()) return;
        saving = true;
        try {
            update as system changed;
        } finally {
            saving = false;
            forget();
        }
    }

    // ---------- what KvellOnePerson saves, and KvellErase takes out, under the access lock ----------

    /** These jobs are this person's from now on, said by whoever is signed in. A job that was someone's already keeps the number it had before that; `had` gives the others'. */
    public static void putTogether(String person, List<String> jobs, Map<String, String> had) {
        List<Kvell_Person_Job__c> moved = new List<Kvell_Person_Job__c>();
        List<Kvell_Person_Job__c> added = new List<Kvell_Person_Job__c>();
        String at = KvellAccessNow.at();
        for (String job : jobs) {
            Kvell_Person_Job__c row = new Kvell_Person_Job__c(Person__c = person, By__c = UserInfo.getUserId(), At__c = at);
            Kvell_Person_Job__c was = null;
            for (Kvell_Person_Job__c one : all()) if (job.equals(one.Job__c)) was = one;
            if (was != null) {
                row.Id = was.Id;
                // Whose it was until now, so when it was joined with those it comes with is still known (DATA-81).
                List<Map<String, Object>> before = whoseBefore(was);
                before.add(new Map<String, Object>{ 'Person' => was.Person__c, 'At' => was.At__c });
                row.Before__c = JSON.serialize(before);
                // Worked out anew for who it is one of now (DATA-76).
                row.Taken__c = null;
                row.Length__c = null;
                row.Redo__c = null;
                row.Told__c = null;
                moved.add(row);
                continue;
            }
            row.Job__c = job;
            row.Number__c = had.get(job);
            added.add(row);
        }
        saving = true;
        try {
            if (!moved.isEmpty()) update as system moved;
            if (!added.isEmpty()) insert as system added;
        } finally {
            saving = false;
            forget();
        }
    }

    /** These say nothing any more. */
    public static void takeOut(List<Kvell_Person_Job__c> rows) {
        saving = true;
        try {
            delete as system rows;
        } finally {
            saving = false;
            forget();
        }
    }

    /** For the trigger alone: every save is refused but this class's own, whoever makes it, however; `isOurs` says whether it is of a kind this class makes. */
    public static void guard(List<SObject> rows, Boolean isOurs) {
        if (saving && isOurs) return;
        if (Test.isRunningTest() && openInTest) return;
        for (SObject row : rows) row.addError(NOT_BY_HAND);
    }
}
