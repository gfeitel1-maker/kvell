/**
 * Salesforce's own shares of the departments of a center moved over, made to match the access question
 * (docs/engineering/access-salesforce.md, "Shares"): one row for each person who may open a department today, always worked out
 * from nothing but the access records as they are saved, under the access lock. Kvell itself never relies on them: a share only
 * lets Salesforce show the person the records the question already opens.
 *
 * Without sharing, in system mode, for whoever is signed in; it decides nothing about who may. In a center not moved over,
 * which every center is yet, every method here does nothing at all.
 */
public without sharing class KvellAccessShares {
    private static final String REASON = Schema.Kvell_Center__Share.RowCause.Chosen__c;
    /** The most share rows one save writes, and one piece of the job, which has the whole of Salesforce's 10,000 to itself. */
    @TestVisible
    private static Integer mostInSave = 5000;
    @TestVisible
    private static Integer mostInPiece = 9000;
    /** A person whose share rows a test has Salesforce refuse; it counts only while a test runs. */
    @TestVisible
    private static Id refusedInTest;

    /**
     * For a save that has just changed access, after its records are saved: matches the rows of these departments, and in every
     * other department the rows of these people alone (neither set null). It holds to this:
     * - it takes the access lock again and reads the records afresh, so what is saved decides, never what the caller holds;
     *   BusyException when the caller had not taken the lock first and someone else has it;
     * - rows that must go are deleted before any is added, these people's first, and a row Salesforce refuses undoes nothing;
     * - at most 5,000 rows are written. Whatever that leaves, or Salesforce refused, is asked of matchEverything at once.
     */
    public static void match(Set<Id> departments, Set<Id> people) {
        if (KvellAccessStore.movedOver() && !isMatched(departments, people, mostInSave)) matchEverything();
    }

    /**
     * Matches every department, as a job of its own started now, unless one is waiting that hasn't begun. One already running
     * may be past what was just changed, so it doesn't count. Safe to ask for at any time: matching twice changes nothing more.
     * When Salesforce takes no more jobs just now, nothing is started and nothing fails: the hourly one does it.
     */
    public static void matchEverything() {
        if (KvellAccessStore.movedOver()) KvellAccessJob.begin(new KvellAccessJob(false), new Set<String>{ 'Holding', 'Queued' });
    }

    /** For KvellAccessJob alone: one piece of it. True when every row of these departments is now right; false when any isn't, or someone else is changing access. */
    public static Boolean matchPiece(Set<Id> departments) {
        if (!KvellAccessStore.movedOver()) return false;
        try {
            return isMatched(departments, new Set<Id>(), mostInPiece);
        } catch (KvellAccessStore.BusyException e) {
            return false; // the next run does it
        }
    }

    /** The rows of these departments, and of these people everywhere, matched: whether every one is right now. Writes no more than `most`. */
    private static Boolean isMatched(Set<Id> departments, Set<Id> people, Integer most) {
        Map<String, Object> center;
        try {
            center = KvellAccessStore.lock();
        } catch (KvellAccessStore.UnreadableException e) {
            center = null; // as with no day: nobody opens anything, so every row goes; but nobody can say that is right
        }
        String day = KvellAccessNow.day(center);
        Map<Id, Set<String>> missing = wanted(center, day, departments, people);
        center = null; // large: let go before the rows are read

        Boolean tooMany = false;
        List<Kvell_Center__Share> going = new List<Kvell_Center__Share>();
        List<Kvell_Center__Share> others = new List<Kvell_Center__Share>();
        for (Kvell_Center__Share row : [
            SELECT Id, ParentId, UserOrGroupId, RowCause, AccessLevel FROM Kvell_Center__Share
            WHERE ParentId IN :departments OR UserOrGroupId IN :people WITH SYSTEM_MODE
        ]) {
            String cause = row.RowCause;
            if (!canDelete(cause)) continue;
            Set<String> theirs = missing.get(row.ParentId);
            // Right as it is, and so no longer missing.
            if (cause == REASON && row.AccessLevel == 'Edit' && theirs != null && theirs.remove((String) row.UserOrGroupId)) continue;
            if (people.contains(row.UserOrGroupId)) going.add(row);
            else if (others.size() < most) others.add(row);
            else tooMany = true;
        }
        going.addAll(others);
        others = null;
        while (going.size() > most) {
            going.remove(going.size() - 1);
            tooMany = true;
        }

        List<Kvell_Center__Share> coming = new List<Kvell_Center__Share>();
        for (Id department : missing.keySet()) {
            for (String person : missing.get(department)) {
                if (tooMany || going.size() + coming.size() >= most) {
                    tooMany = true;
                    break;
                }
                coming.add(new Kvell_Center__Share(ParentId = department, UserOrGroupId = (Id) person, AccessLevel = 'Edit', RowCause = REASON));
            }
        }

        // Deletes first; and row by row (false), so one that fails never undoes a refusal.
        Boolean allSaved = !takesOutRefused(going);
        for (Database.DeleteResult result : Database.delete(going, false, AccessLevel.SYSTEM_MODE)) allSaved = allSaved && result.isSuccess();
        if (takesOutRefused(coming)) allSaved = false;
        for (Database.SaveResult result : Database.insert(coming, false, AccessLevel.SYSTEM_MODE)) allSaved = allSaved && result.isSuccess();
        return day != null && !tooMany && allSaved;
    }

    /**
     * Who should have a row, by department: everyone who opens it today and isn't turned off, for these departments; for every
     * other one, only those among these people. A department that isn't there has none.
     */
    private static Map<Id, Set<String>> wanted(Map<String, Object> center, String day, Set<Id> departments, Set<Id> people) {
        Set<String> asked = new Set<String>();
        for (Kvell_Center__c c : [SELECT Id FROM Kvell_Center__c WITH SYSTEM_MODE]) {
            if (departments.contains(c.Id) || !people.isEmpty()) asked.add((String) c.Id);
        }
        Set<String> these = new Set<String>();
        for (Id person : people) these.add((String) person);
        Map<String, Set<String>> open = KvellMay.whoOpens(KvellAccessNow.handedOver(center, KvellAccessNow.off(center)), asked, day);
        Map<Id, Set<String>> found = new Map<Id, Set<String>>();
        for (String part : asked) {
            Id department = (Id) part;
            Set<String> who = open.get(part);
            if (!departments.contains(department)) who.retainAll(these);
            found.put(department, who);
        }
        return found;
    }

    /**
     * Those of these people who open a department today that no share of their own shows them, nor owning it: whatever else shows
     * them it can't be taken away yet. All of them when nobody can say who opens what.
     */
    public static Set<Id> notShown(Set<Id> people) {
        Map<String, Object> center = KvellAccessStore.read();
        String day = KvellAccessNow.day(center);
        if (day == null) return people;
        Map<Id, Set<String>> missing = wanted(center, day, new Set<Id>(), people);
        center = null; // large: let go before the rows are read
        for (Kvell_Center__Share row : [SELECT ParentId, UserOrGroupId, RowCause, AccessLevel FROM Kvell_Center__Share WHERE UserOrGroupId IN :people WITH SYSTEM_MODE]) {
            String cause = row.RowCause;
            Set<String> theirs = missing.get(row.ParentId);
            if (theirs != null && (cause == 'Owner' || (cause == REASON && row.AccessLevel == 'Edit'))) theirs.remove((String) row.UserOrGroupId);
        }
        Set<Id> found = new Set<Id>();
        for (Set<String> some : missing.values()) for (String person : some) found.add((Id) person);
        return found;
    }

    /** Those of these people whom a row Kvell can delete still names, at any department. */
    public static Set<Id> stillNamed(Set<Id> people) {
        Set<Id> found = new Set<Id>();
        for (Kvell_Center__Share row : [SELECT UserOrGroupId, RowCause FROM Kvell_Center__Share WHERE UserOrGroupId IN :people WITH SYSTEM_MODE]) {
            if (canDelete(row.RowCause)) found.add(row.UserOrGroupId);
        }
        return found;
    }

    /** An owner's row, a sharing rule's or a role's is Salesforce's own, and can't be deleted. */
    public static Boolean canDelete(String cause) {
        return cause == 'Manual' || cause.endsWith('__c');
    }

    /** Takes the rows naming the person a test has refused out of these, as Salesforce would leave them unsaved; whether there were any. */
    private static Boolean takesOutRefused(List<Kvell_Center__Share> rows) {
        Boolean found = false;
        if (!Test.isRunningTest() || refusedInTest == null) return found;
        for (Integer i = rows.size() - 1; i >= 0; i--) {
            if (rows[i].UserOrGroupId != refusedInTest) continue;
            rows.remove(i);
            found = true;
        }
        return found;
    }
}
