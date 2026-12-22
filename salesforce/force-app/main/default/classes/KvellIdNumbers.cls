/**
 * Teachers' ID numbers (D235, D280; docs/protocol/records.md DATA-63 to DATA-66, file.md FILE-21): one
 * series for the whole center, across every location, with each location holding the last number Kvell
 * made (`Last_Id_Number__c`); the center's last is the highest of them. KvellDoor asks here to make a
 * number, to check one and to number the teachers a center had before there were numbers, so every
 * keeper answers alike (the shared cases, core/door/cases).
 *
 * A change that makes or sets a number first locks every location's record (`FOR UPDATE`), then reads
 * the center's last and every number held, so two changes at once can't make one number twice: the
 * second waits for the first's save, then reads what it made. What is read is kept for the one change
 * (reset when a change begins) and added to as the change makes or accepts numbers, so many teachers
 * in one change cost one read. The last is saved once, at the end of the change (`flush`), so a change
 * that also changes the location's record never refuses itself.
 *
 * Numbers are compared as text ignoring letter case (never as numbers: "007" is not "7"), deliberately
 * and the same in every keeper. The reads and saves of every location and teacher, the ones the
 * signed-in admin may not open too, are done by one class without sharing (Everywhere); it answers
 * numbers and ids, and names only for KvellDoor to show where the admin may see them.
 */
public with sharing class KvellIdNumbers {
    /** Who holds a number: the teacher (null for one this change is making), their name and the number as held. */
    public class Holder {
        public Id teacherId;
        public String name;
        public String held;
    }

    /** Teachers numbered at one go, so one call stays within what Salesforce allows in one save. */
    private static final Integer MOST_NUMBERED = 5000;

    private static Boolean loaded = false;
    private static Boolean dirty = false;
    private static Decimal last = 0; // the center's last: the highest of its locations'
    private static Id lastNumberedAt; // the location of the teacher numbered last by numberLegacy
    private static Map<Id, Decimal> lastAt = new Map<Id, Decimal>(); // what each location holds now
    private static Map<String, List<Holder>> taken = new Map<String, List<Holder>>(); // lower-cased number -> who holds it

    /** A change begins: nothing read for an earlier one (or one rolled back) is kept. */
    public static void reset() {
        loaded = false;
        dirty = false;
        lastNumberedAt = null;
        last = 0;
        lastAt = new Map<Id, Decimal>();
        taken = new Map<String, List<Holder>>();
    }

    /** A number as it is held: spaces at either end left out, null when nothing is left. */
    public static String tidy(Object value) {
        if (value == null) return null;
        String text = String.valueOf(value).trim();
        return String.isBlank(text) ? null : text;
    }

    private static String key(String idNumber) {
        return idNumber.toLowerCase('en_US');
    }

    /** DATA-65: two numbers are the same when they are the same text ignoring letter case. */
    public static Boolean same(String a, String b) {
        return key(a).equals(key(b));
    }

    /** Locks every location's record, then reads the center's last and every number held, once for the change. */
    public static void load() {
        if (loaded) return;
        new Everywhere().read();
        loaded = true;
    }

    /** Another teacher holding `number` (`self`: the teacher it is for, null for one being made), the first added; null when none. */
    public static Holder holder(Id self, String idNumber) {
        List<Holder> holders = taken.get(key(idNumber));
        if (holders == null) return null;
        for (Holder h : holders) {
            if (self == null || h.teacherId != self) return h;
        }
        return null;
    }

    /** DATA-64: the next whole number after the last, on while a teacher holds it; it becomes the last, saved at the end of the change. */
    public static String make() {
        Decimal n = last;
        do {
            n = n + 1;
        } while (taken.containsKey(String.valueOf(n.longValue())));
        last = n;
        dirty = true;
        return String.valueOf(n.longValue());
    }

    public static void hold(Id teacherId, String name, String idNumber) {
        Holder h = new Holder();
        h.teacherId = teacherId;
        h.name = name;
        h.held = idNumber;
        String k = key(idNumber);
        if (!taken.containsKey(k)) taken.put(k, new List<Holder>());
        taken.get(k).add(h);
    }

    /** A teacher's number changes: what they held is theirs no more. */
    public static void release(Id teacherId) {
        for (List<Holder> holders : taken.values()) {
            for (Integer i = holders.size() - 1; i >= 0; i--) {
                if (holders[i].teacherId == teacherId) holders.remove(i);
            }
        }
        for (String k : new List<String>(taken.keySet())) {
            if (taken.get(k).isEmpty()) taken.remove(k);
        }
    }

    /** A location made in this change has its own last (a Kvell file's, FILE-21): the center's last is never behind it. */
    public static void locationMade(Id location, Object theirs) {
        Decimal n = theirs == null ? 0 : Decimal.valueOf(String.valueOf(theirs));
        lastAt.put(location, n);
        if (loaded && n > last) last = n;
    }

    /** The end of a change: the last number made saved on `location`, when it is more than that location holds. */
    public static void flush(Id location) {
        if (!loaded || !dirty || location == null) return;
        dirty = false;
        Decimal own = lastAt.containsKey(location) ? lastAt.get(location) : 0;
        if (last <= own) return;
        new Everywhere().save(location, last);
        lastAt.put(location, last);
    }

    /**
     * DATA-66: every teacher of the center with no number, oldest first, given the next number as DATA-64
     * makes it, before anything else in the change is saved; how many. The last is saved at the end of
     * the change (flush). Locks and reads first, then asks again, so teachers another change just numbered are left.
     */
    public static Integer numberLegacy() {
        if (new Everywhere().waiting().isEmpty()) return 0;
        load();
        List<Kvell_Teacher__c> waiting = new Everywhere().waiting();
        for (Kvell_Teacher__c t : waiting) {
            t.Employee_Number__c = make();
            hold(t.Id, t.Name, t.Employee_Number__c);
            lastNumberedAt = t.Center__c;
        }
        new Everywhere().save(waiting);
        return waiting.size();
    }

    /**
     * The deploy step (salesforce/skills/deploy-to-org): number the teachers a center had before there
     * were numbers, from anonymous Apex, `KvellIdNumbers.numberWaiting();`. It can be run again: it does nothing
     * when every teacher has one. How many it numbered.
     */
    public static Integer numberWaiting() {
        reset();
        Integer numbered = numberLegacy();
        // Saved on the location of the teacher numbered last (every location's last counts toward the center's).
        if (numbered > 0) flush(lastNumberedAt);
        return numbered;
    }

    /** The only code here that looks past what the signed-in person can open: it reads and saves numbers, and answers ids and numbers. */
    private without sharing class Everywhere {
        void read() {
            for (Kvell_Center__c c : [SELECT Id, Last_Id_Number__c FROM Kvell_Center__c WITH SYSTEM_MODE FOR UPDATE]) {
                Decimal n = c.Last_Id_Number__c == null ? 0 : c.Last_Id_Number__c;
                lastAt.put(c.Id, n);
                if (n > last) last = n;
            }
            for (Kvell_Teacher__c t : [
                SELECT Id, Name, Employee_Number__c FROM Kvell_Teacher__c WHERE Employee_Number__c != null WITH SYSTEM_MODE ORDER BY CreatedDate, Id
            ]) {
                hold(t.Id, String.isBlank(t.Name) ? '(no name)' : t.Name.trim(), t.Employee_Number__c);
            }
        }

        List<Kvell_Teacher__c> waiting() {
            return [
                SELECT Id, Name, Center__c FROM Kvell_Teacher__c WHERE Employee_Number__c = null WITH SYSTEM_MODE ORDER BY CreatedDate, Id LIMIT :MOST_NUMBERED
            ];
        }

        void save(List<Kvell_Teacher__c> teachers) {
            update as system teachers;
        }

        void save(Id location, Decimal idNumber) {
            Kvell_Center__c center = new Kvell_Center__c(Id = location, Last_Id_Number__c = idNumber);
            update as system center;
        }
    }
}
