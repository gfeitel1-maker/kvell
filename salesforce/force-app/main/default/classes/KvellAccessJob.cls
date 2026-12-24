/**
 * The job that keeps Salesforce's shares of a center moved over right (docs/engineering/access-salesforce.md, "Shares"): every
 * department matched afresh, 10 a piece, whatever was there before. That is what makes a first and a last day take effect, and
 * what repairs a run that failed. The first hourly run of the center's day then looks for who Salesforce shows a department that
 * Kvell refuses them ("Who still sees a department in Salesforce"); while there is no day, every hourly run does. Each piece is a
 * save of its own, so one that fails undoes no other.
 *
 * KvellAccessHourly starts it every hour, finding it by name, once someone schedules that: nothing here does. In a center not
 * moved over it ends at once.
 */
public without sharing class KvellAccessJob implements Database.Batchable<String>, Database.Stateful, Schedulable {
    private static final String NAME = 'KvellAccessJob';
    private static final Integer DEPARTMENTS_A_PIECE = 10;
    /** Salesforce answers for one person and 200 records a query, and allows a piece 200 queries: 100 of them are for this. */
    private static final Integer QUERIES_A_PIECE = 100;
    private static final Integer RECORDS_A_QUERY = 200;
    /** The most people kept by name: those Salesforce shows the most departments. */
    @TestVisible
    private static Integer mostKept = 500;
    private static final Integer DEPARTMENTS_KEPT = 3;
    /** The only people a test has the look ask about, since the org it runs in has its own, a query each; it counts only while a test runs. */
    @TestVisible
    private static Set<Id> askedInTest;

    /** Whether this run looks, when it is the first of the day, for who Salesforce shows too much. */
    private Boolean looks;
    private Datetime begun;
    /** The center's own day as it began; null when its zone can't be read. */
    private String day;
    /** The pieces not yet done, of matching and of looking; null when there are none of that kind to do. */
    private Integer toMatch;
    private Integer toLook;
    /** Who was found so far, those with the most departments, and how many people in all. */
    private List<Past> shown = new List<Past>();
    private Integer people = 0;

    /** Someone Salesforce shows departments Kvell refuses them. */
    private class Past implements Comparable {
        private Id person;
        private Integer departments = 0;
        private List<Id> first = new List<Id>();

        /** The most departments first. */
        public Integer compareTo(Object other) {
            Past that = (Past) other;
            if (departments != that.departments) return departments > that.departments ? -1 : 1;
            return ((String) person).compareTo((String) that.person);
        }
    }

    /** The hourly run: Type.newInstance needs a constructor with nothing given. */
    public KvellAccessJob() {
        this(true);
    }

    public KvellAccessJob(Boolean looks) {
        this.looks = looks;
    }

    /** For KvellAccessHourly: starts a run, unless one is waiting or running still. */
    public void execute(SchedulableContext context) {
        if (KvellAccessStore.movedOver()) begin(this, new Set<String>{ 'Holding', 'Queued', 'Preparing', 'Processing' });
    }

    /** Starts this job unless one is in any of these states; nothing fails when Salesforce takes no more jobs just now. */
    public static void begin(KvellAccessJob job, Set<String> unless) {
        if (![SELECT Id FROM AsyncApexJob WHERE JobType = 'BatchApex' AND ApexClass.Name = :NAME AND Status IN :unless WITH SYSTEM_MODE LIMIT 1].isEmpty()) return;
        try {
            Database.executeBatch(job, 1);
        } catch (AsyncException e) {
            System.debug(LoggingLevel.WARN, 'Kvell\'s shares were not matched now; the hourly job will: ' + e.getMessage());
        }
    }

    /** The pieces, each the ids of its departments or of its people, the departments' first. */
    public Iterable<String> start(Database.BatchableContext context) {
        List<String> pieces = new List<String>();
        if (!KvellAccessStore.movedOver()) return pieces;
        begun = Datetime.now();
        List<Id> departments = everyDepartment();
        pieces.addAll(cut(departments, DEPARTMENTS_A_PIECE));
        toMatch = pieces.size();
        if (looks) {
            day = KvellAccessNow.day(KvellAccessStore.read());
            if (!isLookedAt(day)) {
                Integer queriesEach = Math.max(1, (departments.size() + RECORDS_A_QUERY - 1) / RECORDS_A_QUERY);
                List<String> looking = cut(whoReads(), Math.max(1, QUERIES_A_PIECE / queriesEach));
                toLook = looking.size();
                pieces.addAll(looking);
            }
        }
        return pieces;
    }

    public void execute(Database.BatchableContext context, List<String> pieces) {
        for (String piece : pieces) {
            List<Id> ids = new List<Id>();
            for (String one : piece.split(',')) ids.add((Id) one);
            if (ids[0].getSObjectType() == User.SObjectType) {
                look(ids);
                toLook--;
            } else if (KvellAccessShares.matchPiece(new Set<Id>(ids))) {
                toMatch--;
            }
        }
    }

    /** What was found is kept only when every piece of it was done, and every share is right; otherwise what was kept before stays. */
    public void finish(Database.BatchableContext context) {
        Datetime sharesAt = toMatch == 0 ? begun : null;
        String seenPast = toLook == 0 ? JSON.serialize(new Map<String, Object>{ 'At' => Datetime.now(), 'Day' => day, 'People' => people, 'Most' => kept() }) : null;
        if (sharesAt != null || seenPast != null) KvellAccessStore.keepFound(sharesAt, seenPast);
    }

    private List<Object> kept() {
        List<Object> found = new List<Object>();
        for (Past one : shown) found.add(new Map<String, Object>{ 'User' => one.person, 'Count' => one.departments, 'First' => one.first });
        return found;
    }

    /** Whether the look was already finished on this day of the center's; never when there is no day, so it is looked at until there is one again. */
    private static Boolean isLookedAt(String day) {
        if (day == null) return false;
        String text = KvellAccessStore.seenPast();
        if (String.isBlank(text)) return false;
        try {
            Map<String, Object> last = (Map<String, Object>) JSON.deserializeUntyped(text);
            return last.get('Day') == day;
        } catch (Exception e) {
            return false; // it can't be read: look again
        }
    }

    /** Which departments each of these people can read in Salesforce, less those the question opens to them: it only reads, so it takes no lock. */
    private void look(List<Id> asked) {
        Map<String, Object> center = KvellAccessStore.read();
        List<Id> departments = everyDepartment();
        Set<String> parts = new Set<String>();
        List<List<Id>> groups = new List<List<Id>>();
        for (Id department : departments) {
            parts.add((String) department);
            if (groups.isEmpty() || groups[groups.size() - 1].size() == RECORDS_A_QUERY) groups.add(new List<Id>());
            groups[groups.size() - 1].add(department);
        }
        Map<String, Set<String>> open = KvellMay.whoOpens(KvellAccessNow.handedOver(center, KvellAccessNow.off(center)), parts, KvellAccessNow.day(center));
        center = null;
        for (Id person : asked) {
            Set<Id> read = new Set<Id>();
            for (List<Id> some : groups) {
                for (UserRecordAccess r : [SELECT RecordId FROM UserRecordAccess WHERE UserId = :person AND RecordId IN :some AND HasReadAccess = true WITH SYSTEM_MODE]) read.add(r.RecordId);
            }
            Past one = new Past();
            one.person = person;
            for (Id department : departments) {
                if (!read.contains(department) || open.get((String) department).contains((String) person)) continue;
                one.departments++;
                if (one.first.size() < DEPARTMENTS_KEPT) one.first.add(department);
            }
            if (one.departments == 0) continue;
            people++;
            shown.add(one);
        }
        shown.sort();
        while (shown.size() > mostKept) shown.remove(shown.size() - 1);
    }

    /** Every department, with a part or not, by name. */
    private static List<Id> everyDepartment() {
        List<Id> found = new List<Id>();
        for (Kvell_Center__c c : [SELECT Id FROM Kvell_Center__c WITH SYSTEM_MODE ORDER BY Name, Id]) found.add(c.Id);
        return found;
    }

    /**
     * Every active person a permission set or profile lets read a location, whichever it is: a center may have copied Kvell's.
     * Those it lets see every one are left out, since People and access names them itself.
     */
    private static List<Id> whoReads() {
        Set<Id> reading = new Set<Id>();
        Set<Id> seeingAll = new Set<Id>();
        for (ObjectPermissions p : [
            SELECT ParentId, PermissionsViewAllRecords, PermissionsModifyAllRecords FROM ObjectPermissions
            WHERE SobjectType = 'Kvell_Center__c' AND PermissionsRead = true WITH SYSTEM_MODE
        ]) {
            reading.add(p.ParentId);
            if (p.PermissionsViewAllRecords || p.PermissionsModifyAllRecords) seeingAll.add(p.ParentId);
        }
        for (PermissionSet s : [SELECT Id FROM PermissionSet WHERE PermissionsViewAllData = true OR PermissionsModifyAllData = true WITH SYSTEM_MODE]) seeingAll.add(s.Id);
        Set<Id> found = holding(reading);
        found.removeAll(holding(seeingAll));
        if (Test.isRunningTest() && askedInTest != null) found.retainAll(askedInTest);
        return new List<Id>(found);
    }

    /** The active people holding any of these permission sets, a profile's own among them, directly or through a group. */
    private static Set<Id> holding(Set<Id> sets) {
        Set<Id> found = new Set<Id>();
        for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSetId IN :sets AND Assignee.IsActive = true WITH SYSTEM_MODE]) found.add(a.AssigneeId);
        for (PermissionSetAssignment a : [
            SELECT AssigneeId FROM PermissionSetAssignment
            WHERE PermissionSetGroupId IN (SELECT PermissionSetGroupId FROM PermissionSetGroupComponent WHERE PermissionSetId IN :sets)
            AND Assignee.IsActive = true WITH SYSTEM_MODE
        ]) found.add(a.AssigneeId);
        return found;
    }

    /** These ids in pieces of so many, each written as one text. */
    private static List<String> cut(List<Id> ids, Integer size) {
        List<String> pieces = new List<String>();
        List<String> piece = new List<String>();
        for (Id id : ids) {
            piece.add((String) id);
            if (piece.size() < size) continue;
            pieces.add(String.join(piece, ','));
            piece = new List<String>();
        }
        if (!piece.isEmpty()) pieces.add(String.join(piece, ','));
        return pieces;
    }
}
