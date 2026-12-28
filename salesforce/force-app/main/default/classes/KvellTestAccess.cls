/**
 * A center moved over to People and access, for tests alone (docs/engineering/access-salesforce.md). `past` makes one without
 * the move (KvellTestMove goes through it): it sets a flag private to KvellAccessStore, which only test code can reach and which
 * counts only while a test runs. Every name is invented.
 */
@IsTest
public without sharing class KvellTestAccess {
    public static final String ZONE = 'America/New_York';

    /** An ordinary save of one record, as other code, the API or someone's own import would make it. */
    public static void plainly(String operation, SObject row) {
        plainly(operation, new List<SObject>{ row });
    }

    private static void plainly(String operation, List<SObject> rows) {
        if (operation == 'insert') insert rows;
        else if (operation == 'update') update rows;
        else if (operation == 'delete') delete rows;
        else undelete rows;
    }

    /** The same, past the triggers of the two access objects, and of the one that says which jobs are one person's. */
    public static void past(String operation, SObject row) {
        past(operation, new List<SObject>{ row });
    }

    /** The same, for many rows of one object in one save. */
    public static void past(String operation, List<SObject> rows) {
        pastTheTriggers(operation, rows);
        KvellAccessStore.moved = null; // as a new transaction would find it
        KvellAccessStore.forget();
        KvellPersonJobs.forget();
    }

    private static void pastTheTriggers(String operation, List<SObject> rows) {
        KvellPersonJobs.openInTest = true;
        KvellAccessStore.openInTest = true;
        try {
            plainly(operation, rows);
        } finally {
            KvellAccessStore.openInTest = false;
            KvellPersonJobs.openInTest = false;
        }
    }

    /** Moves this test's center over, its access holding these records. */
    public static Kvell_Access__c moveOver(Map<String, Object> center) {
        Kvell_Access__c row = new Kvell_Access__c(Key__c = 'center', Body_1__c = JSON.serialize(center));
        past('insert', row);
        return row;
    }

    /** Every department given to the queue and kept to the people chosen, as the move's tidying does; the shares stay as they are. */
    public static void giveToQueue() {
        giveToQueue(new Map<Id, Kvell_Center__c>([SELECT Id FROM Kvell_Center__c]).keySet());
    }

    /** The same, of these alone. */
    public static void giveToQueue(Set<Id> departments) {
        for (Id department : departments) Assert.isTrue(KvellAccessDepartments.giveToQueue(department), 'a department given to the queue');
    }

    /** That the copy beside the move is the records as they are kept, to the letter, and at the newest entry; with none at all, that nothing was ever saved here. */
    public static void assertCopied(Boolean isSaved, String what) {
        List<Kvell_Move__c> copies = [SELECT Copy_1__c, Copy_2__c, Copy_3__c, Copy_4__c, Copy_Place__c FROM Kvell_Move__c WHERE Copy_Place__c != null];
        if (copies.isEmpty()) {
            Assert.isFalse(isSaved, what + ': there is no copy');
            return;
        }
        Kvell_Access__c kept = [SELECT Body_1__c, Body_2__c, Body_3__c, Body_4__c FROM Kvell_Access__c];
        List<String> records = new List<String>{ kept.Body_1__c, kept.Body_2__c, kept.Body_3__c, kept.Body_4__c };
        List<String> copied = new List<String>{ copies[0].Copy_1__c, copies[0].Copy_2__c, copies[0].Copy_3__c, copies[0].Copy_4__c };
        for (Integer i = 0; i < 4; i++) Assert.isTrue(records[i] == null ? copied[i] == null : records[i].equals(copied[i]), what + ': piece ' + (i + 1) + ' of the copy is not the records\'');
        List<Kvell_Access_Entry__c> last = [SELECT Seq__c FROM Kvell_Access_Entry__c ORDER BY Seq__c DESC LIMIT 1];
        Assert.areEqual(last.isEmpty() ? -1 : last[0].Seq__c.intValue(), copies[0].Copy_Place__c.intValue(), what + ': the copy\'s place');
    }

    /** The center moved over by someone else in the middle of a call: what that call has read already it still remembers. */
    public static void moveOverMeanwhile() {
        pastTheTriggers('insert', new List<SObject>{ new Kvell_Access__c(Key__c = 'center', Body_1__c = '{}') });
    }

    /** These records in place of those kept, as if a change had made them; nothing else is touched. */
    public static void keep(Map<String, Object> center) {
        keepText(JSON.serialize(center));
    }

    /** The same, saved by someone else in the middle of a call: what that call has read already it still remembers. */
    public static void keepMeanwhile(Map<String, Object> center) {
        pastTheTriggers('update', new List<SObject>{ new Kvell_Access__c(Id = [SELECT Id FROM Kvell_Access__c].Id, Body_1__c = JSON.serialize(center)) });
    }

    public static void keepText(String text) {
        past('update', new Kvell_Access__c(Id = [SELECT Id FROM Kvell_Access__c].Id, Body_1__c = text));
    }

    /**
     * The start of the next second, waited for, as the access record writes a moment. A save keeps the second it was made in and no more,
     * and a read is cut to its second (KvellDoor.parseSeen): so everything saved before this is before it, and a save after it by
     * someone else counts as since it (KvellDoor.savedSince).
     */
    public static String between() {
        Long next = (Datetime.now().getTime() / 1000 + 1) * 1000;
        while (Datetime.now().getTime() < next) continue;
        return KvellAccessNow.written(Datetime.newInstance(next));
    }

    // ---------- access records ----------

    /** So many days from today at the center, as the records write a day. */
    public static String day(Integer fromToday) {
        return String.valueOf(Date.valueOf(Datetime.now().format('yyyy-MM-dd', ZONE)).addDays(fromToday));
    }

    public static Map<String, Object> part(String id, String under) {
        return new Map<String, Object>{ 'Id' => id, 'Under' => under };
    }

    public static Map<String, Object> user(Id id, Boolean isSuper) {
        return new Map<String, Object>{ 'Id' => (String) id, 'Person' => 'person of ' + id, 'Super' => isSuper, 'Removed' => false };
    }

    /** A position at a part with one holder. */
    public static Map<String, Object> position(String part, Id holder, String first, String last) {
        return new Map<String, Object>{
            'Id' => 'position ' + part + ' ' + holder, 'Part' => part, 'Title' => 'Director',
            'Holders' => new List<Object>{ new Map<String, Object>{ 'User' => (String) holder, 'From' => first, 'To' => last } }
        };
    }

    public static Map<String, Object> letIn(String part, Id user, String first, String last) {
        return new Map<String, Object>{ 'Id' => 'let-in ' + part + ' ' + user, 'User' => (String) user, 'Part' => part, 'From' => first, 'To' => last };
    }

    public static Map<String, Object> center(List<Object> parts, List<Object> users, List<Object> positions, List<Object> letIns) {
        return new Map<String, Object>{ 'zone' => ZONE, 'parts' => parts, 'users' => users, 'positions' => positions, 'letIns' => letIns };
    }

    // ---------- people ----------

    /** An active person with these permission sets and this role (null for none). Call it inside System.runAs, apart from other records. */
    public static User person(String first, List<String> sets, Id role) {
        return person(first, sets, role, 'kvell.' + first.toLowerCase() + '@example.invalid');
    }

    /** The same, with this email. */
    public static User person(String first, List<String> sets, Id role, String email) {
        User u = new User(
            Alias = first.left(8).toLowerCase(), Email = email, EmailEncodingKey = 'UTF-8', FirstName = first,
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', ProfileId = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1].Id,
            TimeZoneSidKey = 'America/New_York', UserRoleId = role, Username = 'kvell.shares.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        insert u;
        for (PermissionSet s : [SELECT Id FROM PermissionSet WHERE Name IN :sets]) insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = s.Id);
        return u;
    }

    /** The people made here, by first name. */
    public static Map<String, User> people() {
        Map<String, User> found = new Map<String, User>();
        for (User u : [SELECT Id, FirstName FROM User WHERE LastName = 'Example' AND Username LIKE 'kvell.shares.%']) found.put(u.FirstName, u);
        return found;
    }

    /** The locations by the first word of their name. */
    public static Map<String, Id> locations() {
        Map<String, Id> found = new Map<String, Id>();
        for (Kvell_Center__c c : [SELECT Id, Name FROM Kvell_Center__c]) found.put(c.Name.substringBefore(' '), c.Id);
        return found;
    }

    /** The locations Salesforce shows this person, by the first word of their name. */
    public static Set<String> seen(User person) {
        Set<String> found = new Set<String>();
        System.runAs(person) {
            for (Kvell_Center__c c : [SELECT Name FROM Kvell_Center__c WITH USER_MODE]) found.add(c.Name.substringBefore(' '));
        }
        return found;
    }

    /** Every share row but an owner's, as "Maple Dana Chosen__c Edit"; one for a group says "a group". */
    public static Set<String> shares() {
        Map<Id, String> names = new Map<Id, String>();
        for (User u : people().values()) names.put(u.Id, u.FirstName);
        Set<String> found = new Set<String>();
        for (Kvell_Center__Share s : [SELECT UserOrGroupId, RowCause, AccessLevel, Parent.Name FROM Kvell_Center__Share WHERE RowCause != 'Owner']) {
            String who = names.containsKey(s.UserOrGroupId) ? names.get(s.UserOrGroupId) : 'a group';
            found.add(s.Parent.Name.substringBefore(' ') + ' ' + who + ' ' + s.RowCause + ' ' + s.AccessLevel);
        }
        return found;
    }

    public static Id queue() {
        return [SELECT Id FROM Group WHERE DeveloperName = 'Kvell_Departments' AND Type = 'Queue'].Id;
    }

    /**
     * One whole run of the job, piece by piece, here and now: a test may have Salesforce run only one of its own, of one piece.
     * A look asks about the people made here alone, unless the test has said whom: with an org's own, a query each, it could run out of them.
     */
    public static void run(Boolean looks) {
        if (looks && KvellAccessJob.askedInTest == null) KvellAccessJob.askedInTest = new Map<Id, User>(people().values()).keySet();
        KvellAccessJob job = looks ? new KvellAccessJob() : new KvellAccessJob(false);
        Iterator<String> pieces = job.start(null).iterator();
        while (pieces.hasNext()) job.execute(null, new List<String>{ pieces.next() });
        job.finish(null);
    }

    /** How many runs of the job Salesforce has been asked for: compare it with what it was before. */
    public static Integer jobs() {
        return [SELECT COUNT() FROM AsyncApexJob WHERE JobType = 'BatchApex' AND ApexClass.Name = 'KvellAccessJob'];
    }
}
