/**
 * Where a center moved over to People and access keeps which teachers, each a job in a department, are one person
 * (docs/engineering/access-one-person.md): a Kvell_Person_Job__c for each job of someone who has several. No permission set gives anyone
 * a right to one, so this class alone reads and saves them, in system mode and without sharing. It decides nothing about who may
 * know or change them, and answers past what whoever is signed in can open: KvellOnePerson asks who may, and whoever else asks here
 * must never say what it answered.
 *
 * They are read once, by one query, and by none in a center not moved over, where nobody is joined. What was read is kept until forget(): a
 * change forgets it as it begins, and asks only once it holds what everyone who joins or takes apart holds (the access lock), or
 * what they wait for next (the teacher, then the ID numbers' record).
 */
public without sharing class KvellPersonJobs {
    @TestVisible
    private static final String NOT_BY_HAND = 'Only Kvell itself says which jobs are one person\'s. Nothing was saved.';

    /** Every one there is, those saved first being first; null until they are read. */
    private static List<Kvell_Person_Job__c> held;
    /** The department of each teacher they name, as text; null until they are looked up. */
    private static Map<String, String> departments;
    /** True only while this class writes, so the trigger lets that through. */
    private static Boolean saving = false;
    /** Lets a test, and nothing else, past the trigger (KvellTestAccess.past); it counts only while a test runs. Nothing here sets it. */
    @TestVisible
    private static Boolean openInTest = false;

    /** What is asked next is asked of them as they are saved by then. */
    public static void forget() {
        held = null;
        departments = null;
    }

    private static List<Kvell_Person_Job__c> all() {
        if (held == null) {
            held = new List<Kvell_Person_Job__c>();
            if (KvellAccessStore.movedOver()) held = [SELECT Id, Person__c, Job__c, By__c, At__c, Number__c FROM Kvell_Person_Job__c WITH SYSTEM_MODE ORDER BY At__c, Id];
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

    /** Every teacher who is the same person as this one, itself among them; itself alone when nobody is joined with it. */
    public static List<Id> sameAs(Id teacher) {
        List<Id> found = new List<Id>();
        for (Kvell_Person_Job__c one : withJob((String) teacher)) {
            Id job = KvellAccessNow.idIn(one.Job__c);
            if (job != null) found.add(job);
        }
        return found.isEmpty() ? new List<Id>{ teacher } : found;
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
        if (departments == null) {
            Set<Id> teachers = new Set<Id>();
            for (Kvell_Person_Job__c one : all()) {
                Id job = KvellAccessNow.idIn(one.Job__c);
                if (job != null) teachers.add(job);
            }
            departments = new Map<String, String>();
            for (Kvell_Teacher__c t : [SELECT Id, Center__c FROM Kvell_Teacher__c WHERE Id IN :teachers WITH SYSTEM_MODE]) departments.put((String) t.Id, (String) t.Center__c);
        }
        return departments;
    }

    // ---------- what KvellOnePerson saves, under the access lock ----------

    /** These jobs are this person's from now on, said by whoever is signed in. A job that was someone's already keeps the number it had before that; `had` gives the others'. */
    public static void putTogether(String person, List<String> jobs, Map<String, String> had) {
        List<Kvell_Person_Job__c> moved = new List<Kvell_Person_Job__c>();
        List<Kvell_Person_Job__c> added = new List<Kvell_Person_Job__c>();
        String at = KvellAccessNow.at();
        for (String job : jobs) {
            Kvell_Person_Job__c row = new Kvell_Person_Job__c(Person__c = person, By__c = UserInfo.getUserId(), At__c = at);
            for (Kvell_Person_Job__c one : all()) if (job.equals(one.Job__c)) row.Id = one.Id;
            if (row.Id != null) {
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
