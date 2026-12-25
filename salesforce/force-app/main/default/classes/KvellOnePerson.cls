/**
 * One person with several jobs (docs/engineering/access-one-person.md): two teachers in two departments said to be one person, one job
 * taken apart from the others again, and the jobs of whoever has one. It is a part of Kvell's door, answers as core/door/memoryDoor.js does (its
 * changePerson and jobsOf), and holds to this:
 * - only someone who opens the department of every job it is about may, or is told: whatever the reason it can't be, the answer is one
 *   sentence, and jobsOf says there are none, so neither tells anyone of a job they can't open;
 * - a change is made on what whoever asks saw (`jobs`, `seen`), under the access lock, taken first, then the teachers, then the ID numbers'
 *   record: the order KvellDoor takes them. All of it is saved, or none;
 * - KvellPersonJobs keeps who is joined, and alone reads and saves it.
 *
 * The teacher's card asks for both (jobsOf and save); the connector for neither.
 *
 * An older version of Kvell put back leaves this class in the org, so it asks other classes only for what the version before it has too.
 */
public with sharing class KvellOnePerson {
    @TestVisible
    private static final String NOT_JOINED = 'These two can\'t be joined here. Nothing was saved.';
    @TestVisible
    private static final String NOT_APART = 'This can\'t be taken apart here. Nothing was saved.';
    @TestVisible
    private static final String NUMBER_CHANGED = 'ID number changed';

    /** The most characters a change may have: the ids of every job of two people, and more. */
    @TestVisible
    private static final Integer LONGEST_CHANGE = 10000;

    /** Refused, for a reason nobody is told. */
    private class NotHereException extends Exception {}

    /**
     * { do: 'join', one, other, keep, jobs, seen }, `keep` being the one whose ID number stays, or { do: 'apart', job, jobs, seen }, `jobs` being
     * every job it is about as whoever asks saw them. Answers { ok: true }, or { ok: false, kind, message }. A call of its own, so no change
     * through KvellDoor.apply (a file's, an import's, an Undo) can do either.
     */
    public static Map<String, Object> change(Map<String, Object> change) {
        String what = change == null ? null : KvellMay.idOf(change.get('do'));
        Boolean isApart = 'apart'.equals(what);
        Map<String, Object> no = KvellAnswers.refused(isApart ? NOT_APART : NOT_JOINED);
        if (!KvellAccessStore.movedOver() || (!isApart && !'join'.equals(what))) return no;
        KvellIdNumbers.reset(); // what an earlier change read is not this one's
        KvellPersonJobs.forget();
        Savepoint asItWas = Database.setSavepoint();
        try {
            Datetime seen = seenAt(change.get('seen'));
            Map<String, Object> center = KvellAccessStore.lock();
            mustBe(KvellPersonJobs.areReadable());
            if (isApart) takeApart(change, seen);
            else makeOne(change, seen, center);
            KvellIdNumbers.flush();
            return new Map<String, Object>{ 'ok' => true };
        } catch (Exception e) {
            Database.rollback(asItWas);
            if (!isExpected(e)) KvellAnswers.supportCode('One person\'s jobs', e);
            return no;
        } finally {
            KvellAccessStore.letGo();
            KvellPersonJobs.forget();
        }
    }

    /** `change`, as JSON, for the teacher's card. What can't be read as one change is refused as any other. */
    @AuraEnabled
    public static Map<String, Object> save(String change) {
        Object asked = null;
        try {
            if (change != null && change.length() <= LONGEST_CHANGE) asked = JSON.deserializeUntyped(change);
        } catch (Exception e) {
            asked = null;
        }
        return KvellOnePerson.change(asked instanceof Map<String, Object> ? (Map<String, Object>) asked : null);
    }

    /**
     * { ok, now, jobs }: the jobs of whoever has this one, each { id, location, by, at, number }, when they have several and whoever is signed
     * in opens the department of every one; otherwise none, whatever the reason. `by` is the name of whoever joined it, null for one whose
     * name was taken out; `number` is the ID number it had before.
     */
    @AuraEnabled
    public static Map<String, Object> jobsOf(String job) {
        KvellPersonJobs.forget();
        Datetime now = Datetime.now();
        List<Object> jobs = new List<Object>();
        List<Kvell_Person_Job__c> theirs = KvellPersonJobs.withJob(job);
        if (!theirs.isEmpty() && KvellPersonJobs.areReadable()) {
            Map<String, String> departments = KvellPersonJobs.departmentsOfJobs();
            Set<String> places = new Set<String>();
            for (Kvell_Person_Job__c one : theirs) places.add(departments.get(one.Job__c));
            if (opensAll(places)) {
                Map<String, String> names = namesOf(theirs);
                for (Kvell_Person_Job__c one : theirs) {
                    jobs.add(new Map<String, Object>{
                        'id' => one.Job__c, 'location' => departments.get(one.Job__c), 'by' => names.get(one.By__c), 'at' => one.At__c, 'number' => one.Number__c
                    });
                }
            }
        }
        return new Map<String, Object>{ 'ok' => true, 'now' => now, 'jobs' => jobs };
    }

    // ---------- the two changes ----------

    /** Two teachers, and everyone either is joined with already, are one person from now on. */
    private static void makeOne(Map<String, Object> change, Datetime seen, Map<String, Object> center) {
        String one = KvellMay.idOf(change.get('one'));
        String other = KvellMay.idOf(change.get('other'));
        String keep = KvellMay.idOf(change.get('keep'));
        mustBe(one != null && other != null && keep != null && (keep.equals(one) || keep.equals(other)));
        List<Kvell_Person_Job__c> ones = KvellPersonJobs.withJob(one);
        List<Kvell_Person_Job__c> others = KvellPersonJobs.withJob(other);
        List<String> jobs = jobsIn(ones, one);
        jobs.addAll(jobsIn(others, other));
        Map<String, Kvell_Teacher__c> cards = held(jobs, change.get('jobs'), seen);
        Set<Id> places = new Set<Id>();
        for (Kvell_Teacher__c card : cards.values()) places.add(card.Center__c);
        mustBe(places.size() == jobs.size()); // else two in one department, or joined already
        mustBe(numberOf(cards.get(one)) != null && numberOf(cards.get(other)) != null);

        KvellIdNumbers.load();
        String idNumber = numberOf(cards.get(keep));
        mustBe(isFree(idNumber, jobs, cards));
        List<Kvell_Person_Job__c> first = ones.isEmpty() ? others : ones;
        String person = first.isEmpty() ? KvellAccessNow.newId(center) : first[0].Person__c;
        // Those who are that person already stay as they are.
        Set<String> staying = new Set<String>();
        for (Kvell_Person_Job__c row : first) staying.add(row.Job__c);
        List<String> coming = new List<String>();
        Map<String, String> had = new Map<String, String>();
        for (String job : jobs) {
            if (staying.contains(job)) continue;
            coming.add(job);
            had.put(job, numberOf(cards.get(job)));
        }
        KvellPersonJobs.putTogether(person, coming, had);
        giveNumber(jobs, cards, idNumber);
    }

    /** One job is someone else's than the others from now on. Whichever side's number was changed gets one it had, or the next. */
    private static void takeApart(Map<String, Object> change, Datetime seen) {
        String job = KvellMay.idOf(change.get('job'));
        List<Kvell_Person_Job__c> theirs = KvellPersonJobs.withJob(job);
        mustBe(!theirs.isEmpty());
        Map<String, Kvell_Teacher__c> cards = held(jobsIn(theirs, job), change.get('jobs'), seen);
        Kvell_Person_Job__c own = null;
        List<Kvell_Person_Job__c> others = new List<Kvell_Person_Job__c>();
        for (Kvell_Person_Job__c row : theirs) {
            if (row.Job__c.equals(job)) own = row;
            else others.add(row);
        }
        String now = numberOf(cards.get(job));
        List<Kvell_Person_Job__c> changing = now != null && KvellIdNumbers.same(own.Number__c, now) ? others : new List<Kvell_Person_Job__c>{ own };
        List<String> jobs = jobsIn(changing, null);

        KvellIdNumbers.load();
        String idNumber = null;
        for (Kvell_Person_Job__c row : changing) if (idNumber == null && isFree(row.Number__c, jobs, cards)) idNumber = row.Number__c;
        if (idNumber == null) idNumber = KvellIdNumbers.make(null);
        mustBe(idNumber != null); // else there is no room for another
        if (others.size() > 1) KvellElsewhere.leaving(own); // those still joined are told, where that changes what they are told (DATA-79)
        KvellPersonJobs.takeOut(others.size() > 1 ? new List<Kvell_Person_Job__c>{ own } : theirs); // one job alone is nobody joined
        giveNumber(jobs, cards, idNumber);
    }

    /** This number for each of these jobs that has another, with a line in the history of its own department that says only that. */
    private static void giveNumber(List<String> jobs, Map<String, Kvell_Teacher__c> cards, String idNumber) {
        List<Kvell_Teacher__c> changed = new List<Kvell_Teacher__c>();
        for (String job : jobs) if (!idNumber.equals(numberOf(cards.get(job)))) changed.add(new Kvell_Teacher__c(Id = cards.get(job).Id, Employee_Number__c = idNumber));
        if (changed.isEmpty()) return;
        update as user changed;
        for (Kvell_Teacher__c one : changed) {
            Kvell_Teacher__c was = cards.get((String) one.Id);
            Map<String, Object> touched = new Map<String, Object>{
                'o' => 'Kvell_Teacher__c', 'id' => one.Id, 'op' => 'update', 'name' => was.Name,
                'before' => new Map<String, Object>{ 'Employee_Number__c' => was.Employee_Number__c },
                'after' => new Map<String, Object>{ 'Employee_Number__c' => idNumber }
            };
            KvellDoor.log(was.Center__c, NUMBER_CHANGED, 'Teachers', 'Changed', null, new List<Map<String, Object>>{ touched }, null);
        }
    }

    // ---------- what each asks ----------

    /** When whoever asks read what they saw, to the second, as KvellDoor reads it. */
    private static Datetime seenAt(Object value) {
        mustBe(value != null);
        try {
            Datetime at = (Datetime) JSON.deserialize('"' + String.valueOf(value) + '"', Datetime.class);
            return Datetime.newInstanceGmt(at.dateGmt(), Time.newInstance(at.hourGmt(), at.minuteGmt(), at.secondGmt(), 0));
        } catch (Exception e) {
            throw new NotHereException();
        }
    }

    /** Whether no teacher but these holds this number: theirs are put aside while KvellIdNumbers is asked, and given back. */
    private static Boolean isFree(String idNumber, List<String> jobs, Map<String, Kvell_Teacher__c> cards) {
        for (String job : jobs) KvellIdNumbers.release(cards.get(job).Id);
        Boolean isNobodys = KvellIdNumbers.holder(null, idNumber) == null;
        for (String job : jobs) {
            Kvell_Teacher__c card = cards.get(job);
            if (numberOf(card) != null) KvellIdNumbers.hold(card.Id, card.Name, numberOf(card));
        }
        return isNobodys;
    }

    /**
     * The teachers these jobs are, by id, held until this change ends. Refused unless these are the jobs whoever asks saw (`told`: one taken
     * apart since leaves no other sign on a job whose number stayed), they open every one's department, and none of it changed since `seen`.
     */
    private static Map<String, Kvell_Teacher__c> held(List<String> jobs, Object told, Datetime seen) {
        mustBe(told instanceof List<Object> && ((List<Object>) told).size() == jobs.size());
        for (String job : jobs) {
            mustBe(((List<Object>) told).contains(job));
            // Joined since: said by the record alone when it had the number that stayed.
            for (Kvell_Person_Job__c row : KvellPersonJobs.withJob(job)) mustBe(row.At__c.compareTo(KvellAccessNow.written(seen)) <= 0);
        }
        Set<Id> ids = idsOf(jobs);
        Map<String, Kvell_Teacher__c> found = new Map<String, Kvell_Teacher__c>();
        Set<String> places = new Set<String>();
        for (Kvell_Teacher__c t : [
            SELECT Id, Name, Center__c, Employee_Number__c, Erased__c, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
            FROM Kvell_Teacher__c WHERE Id IN :ids WITH USER_MODE FOR UPDATE
        ]) {
            mustBe(!t.Erased__c && !KvellDoor.savedSince(t, seen));
            found.put((String) t.Id, t);
            places.add((String) t.Center__c);
        }
        for (String job : jobs) mustBe(found.containsKey(job));
        mustBe(opensAll(places));
        return found;
    }

    /** Whether whoever is signed in opens every one of these departments today, by the access question and in Salesforce. */
    private static Boolean opensAll(Set<String> departments) {
        Set<String> open = new Set<String>();
        try {
            for (Kvell_Center__c c : KvellLocations.all()) open.add((String) c.Id);
        } catch (Exception e) {
            if (!KvellAnswers.isAccess(e)) throw e;
            return false; // no Kvell Admin: they open none
        }
        return open.containsAll(departments);
    }

    private static List<String> jobsIn(List<Kvell_Person_Job__c> rows, String itself) {
        List<String> jobs = new List<String>();
        for (Kvell_Person_Job__c row : rows) jobs.add(row.Job__c);
        if (jobs.isEmpty()) jobs.add(itself);
        return jobs;
    }

    /** Refused when any of them is no teacher's id. */
    private static Set<Id> idsOf(List<String> jobs) {
        Set<Id> ids = new Set<Id>();
        for (String job : jobs) {
            Id id = KvellLocations.idOf(job);
            mustBe(id != null && id.getSObjectType() == Kvell_Teacher__c.SObjectType);
            ids.add(id);
        }
        return ids;
    }

    private static String numberOf(Kvell_Teacher__c card) {
        return KvellIdNumbers.tidy(card.Employee_Number__c);
    }

    /** The names of whoever said these, by account; one whose name was taken out of Kvell has none. */
    private static Map<String, String> namesOf(List<Kvell_Person_Job__c> rows) {
        Set<String> said = new Set<String>();
        for (Kvell_Person_Job__c row : rows) said.add(row.By__c);
        Set<String> nameless = KvellPeople.nameless(KvellAccessStore.read(), KvellAccessNow.known());
        Map<String, String> names = new Map<String, String>();
        for (User u : KvellAccessNow.named(KvellAccessNow.accounts(said))) if (!nameless.contains((String) u.Id)) names.put((String) u.Id, u.Name);
        return names;
    }

    private static void mustBe(Boolean isSo) {
        if (!isSo) throw new NotHereException();
    }

    /** Whether this is one of the ways a change is refused, and not something wrong in Kvell, which is kept for support. */
    private static Boolean isExpected(Exception e) {
        return e instanceof NotHereException || e instanceof KvellDoor.RefusalException || e instanceof KvellAccessStore.BusyException
            || e instanceof KvellAccessStore.UnreadableException || e instanceof KvellIdNumbers.BusyException || KvellDoor.isBusy(e) || KvellAnswers.isAccess(e);
    }
}
