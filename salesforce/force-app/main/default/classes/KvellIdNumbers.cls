/**
 * Teachers' ID numbers (D235, D280; docs/protocol/records.md DATA-63 to DATA-66, file.md FILE-21): one
 * series for the whole center, across every location. The center's last number made is kept in one
 * record of its own (Kvell_Id_Series__c, key "center"), apart from the locations' records, so keeping it
 * never stamps a location (an Undo of an earlier Setup change still goes through), never goes with a
 * location that is removed, and locking it locks no location (two changes at different locations
 * can't wait for each other over it).
 *
 * A change that makes, types or numbers a teacher's number first locks that one record (`FOR UPDATE`),
 * before its first step, then reads the last and every number held, so two changes at once can't make one
 * number twice: the second waits for the first's save, then reads what it made. When Salesforce stops waiting, KvellDoor
 * answers in plain words (BusyException). The record is made the first time (a unique key means two
 * first adds at once make one: the one that loses reads the winner's, locked). What is read is kept for
 * the one change (reset when a change begins) and added to as the change makes or accepts numbers, so
 * many teachers in one change cost one read. The last is saved once, at the end of the change (`flush`).
 *
 * Numbers are compared as text ignoring letter case (never as numbers: "007" is not "7"), deliberately
 * and the same in every keeper. The reads and saves of every teacher, the ones the signed-in admin may not
 * open too, are done by one class without sharing (Everywhere); it answers numbers and ids, and names only
 * for KvellDoor to show where the admin may see them.
 */
public with sharing class KvellIdNumbers {
    /** Who holds a number: the teacher (null for one this change is making), their name and the number as held. */
    public class Holder {
        public Id teacherId;
        public String name;
        public String held;
    }

    /** When a teacher was last saved, and by whom, before this change numbered them (a number made for them is not a change a read can see, DATA-66). */
    public class Stamp {
        public Datetime savedAt;
        public Id savedBy;
        public SObject editor; // the same person, for their name
    }

    /** The series' record is held by another change, and Salesforce stopped waiting for it. */
    public class BusyException extends Exception {}

    /** DATA-64: the last number is at most 15 digits (the field's room); one more is never made. */
    public static final Decimal MOST = 999999999999999L;

    /** The spaces trimmed from either end of an ID number, the same in every keeper. */
    private static final String SPACE = '[\\t\\n\\u000B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000]';
    private static final String KEY = 'center';

    /** Teachers numbered at one go, so one call stays within what Salesforce allows in one save (and two passes of the deploy step in one run). */
    private static Integer mostNumbered = 4000;
    @TestVisible
    private static Boolean busyInTest = false;

    @TestVisible
    private static void setMostNumbered(Integer n) {
        mostNumbered = n;
    }

    private static Boolean loaded = false;
    private static Boolean dirty = false;
    private static Decimal last = 0; // the center's last
    private static Id seriesId;
    private static Map<String, List<Holder>> taken = new Map<String, List<Holder>>(); // lower-cased number -> who holds it
    private static List<Kvell_Teacher__c> unnumbered = new List<Kvell_Teacher__c>(); // teachers with no number when the lock was had, oldest first
    private static Map<Id, Stamp> stamps = new Map<Id, Stamp>(); // teachers numbered by this change -> how they were saved before

    /** A change begins: nothing read for an earlier one (or one rolled back) is kept. */
    public static void reset() {
        loaded = false;
        dirty = false;
        last = 0;
        seriesId = null;
        taken = new Map<String, List<Holder>>();
        unnumbered = new List<Kvell_Teacher__c>();
        stamps = new Map<Id, Stamp>();
    }

    /** A number as it is held: spaces at either end left out, null when nothing is left. */
    public static String tidy(Object value) {
        if (value == null) return null;
        String text = String.valueOf(value).replaceAll('^' + SPACE + '+|' + SPACE + '+$', '');
        return text.length() == 0 ? null : text;
    }

    private static String key(String idNumber) {
        return idNumber.toLowerCase();
    }

    /** DATA-65: two numbers are the same when they are the same text ignoring letter case. */
    public static Boolean same(String a, String b) {
        return key(a).equals(key(b));
    }

    /** The last number as kept: a whole number from 0 to MOST, else 0. */
    private static Decimal lastOf(Decimal n) {
        return n == null || n < 0 || n > MOST || n != n.setScale(0) ? 0 : n;
    }

    /** Locks the series' record, then reads the center's last and every number held, once for the change. */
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

    /** Whether no teacher but these holds this number (one person's jobs share theirs, DATA-71). */
    public static Boolean isFree(String idNumber, Set<Id> among) {
        List<Holder> holders = taken.get(key(idNumber));
        if (holders == null) return true;
        for (Holder h : holders) if (h.teacherId == null || !among.contains(h.teacherId)) return false;
        return true;
    }

    /**
     * DATA-64: the next whole number after the last, on while a teacher holds it (or it is in `reserved`: those a
     * file opening keeps); it becomes the last, saved at the end of the change. Null when there is no room for another.
     */
    public static String make(Set<String> reserved) {
        Decimal n = last + 1;
        while (n <= MOST && (taken.containsKey(String.valueOf(n.longValue())) || (reserved != null && reserved.contains(String.valueOf(n.longValue()))))) {
            n = n + 1;
        }
        if (n > MOST) return null;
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
        for (String k : new List<String>(taken.keySet())) {
            List<Holder> holders = taken.get(k);
            for (Integer i = holders.size() - 1; i >= 0; i--) {
                if (holders[i].teacherId == teacherId) holders.remove(i);
            }
            if (holders.isEmpty()) taken.remove(k);
        }
    }

    /** FILE-21: a file's last number (a step's `idLast`) raises the center's last; read (and the record locked) first. */
    public static void raise(Decimal n) {
        if (!loaded || n <= last) return;
        last = n;
        dirty = true;
    }

    /** How a teacher was saved before this change numbered them, or null for one it did not number. */
    public static Stamp stampOf(Id teacherId) {
        return stamps.get(teacherId);
    }

    /** The end of a change: the last number made saved in the series' record. */
    public static void flush() {
        if (!loaded || !dirty || seriesId == null) return;
        dirty = false;
        new Everywhere().save(seriesId, last);
    }

    /** The center's last number made, for a Kvell file to carry (FILE-21): read without a lock, 0 when none was made. */
    public static Decimal lastMade() {
        return new Everywhere().peek();
    }

    /**
     * DATA-66: every teacher of the center with no number (never one erased, DATA-67), oldest first, given the next number as DATA-64
     * makes it, before anything else in the change is saved; how many. The last is saved at the end of
     * the change (flush). Asks first without locking, so a change that numbers nobody locks nothing and costs one query; then goes by
     * what was read with the lock held (`load`), so teachers another change just numbered are left. A change that has
     * the lock already asks nothing more. Teachers past the limit wait for the next change.
     */
    public static Integer numberLegacy() {
        if (!loaded && !new Everywhere().anyWaiting()) return 0;
        load();
        List<Kvell_Teacher__c> numbered = new List<Kvell_Teacher__c>();
        List<Kvell_Teacher__c> later = new List<Kvell_Teacher__c>();
        for (Kvell_Teacher__c t : unnumbered) {
            String idNumber = numbered.size() < mostNumbered ? make(null) : null;
            if (idNumber == null) {
                later.add(t);
                continue;
            }
            Stamp was = new Stamp();
            was.savedAt = t.LastModifiedDate;
            was.savedBy = t.LastModifiedById;
            was.editor = t.getSObject('LastModifiedBy');
            stamps.put(t.Id, was);
            hold(t.Id, t.Name == null ? '(no name)' : t.Name.trim(), idNumber);
            numbered.add(new Kvell_Teacher__c(Id = t.Id, Employee_Number__c = idNumber));
        }
        unnumbered = later;
        new Everywhere().save(numbered);
        return numbered.size();
    }

    /**
     * The deploy step (salesforce/skills/deploy-to-org): number the teachers a center had before there
     * were numbers, from anonymous Apex, `KvellIdNumbers.numberWaiting();`. It numbers up to two passes' worth and says how many
     * are still waiting (0 when every teacher has one); run it again while that is more than 0. It does nothing when every
     * teacher has one, so it can be run again. How many are still waiting.
     */
    public static Integer numberWaiting() {
        reset();
        for (Integer pass = 0; pass < 2; pass++) {
            if (numberLegacy() == 0) break;
            flush();
        }
        Integer left = new Everywhere().left();
        System.debug(left == 0 ? 'Every teacher has an ID number.' : left + ' teachers still have no ID number. Run KvellIdNumbers.numberWaiting(); again.');
        return left;
    }

    /** The only code here that looks past what the signed-in person can open: it reads and saves numbers, and answers ids and numbers. */
    private without sharing class Everywhere {
        void read() {
            List<Kvell_Id_Series__c> rows = lock();
            if (rows.isEmpty()) {
                // The first time ever: a unique key means two of these at once make one record. The one that loses
                // waits for the winner's save, is refused for the key, and reads the winner's, locked.
                Database.SaveResult made = Database.insert(new Kvell_Id_Series__c(Name = 'Center', Key__c = KEY, Last__c = 0), false, AccessLevel.SYSTEM_MODE);
                rows = made.isSuccess() ? new List<Kvell_Id_Series__c>{ new Kvell_Id_Series__c(Id = made.getId(), Last__c = 0) } : lock();
                if (rows.isEmpty()) throw new BusyException();
            }
            seriesId = rows[0].Id;
            last = lastOf(rows[0].Last__c);
            for (Kvell_Teacher__c t : [
                SELECT Id, Name, Employee_Number__c, Erased__c, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
                FROM Kvell_Teacher__c WITH SYSTEM_MODE ORDER BY CreatedDate, Id
            ]) {
                if (t.Employee_Number__c == null && !t.Erased__c) unnumbered.add(t); // DATA-67: never an erased person
                String idNumber = tidy(t.Employee_Number__c);
                if (idNumber != null) hold(t.Id, String.isBlank(t.Name) ? '(no name)' : t.Name.trim(), idNumber);
            }
        }

        List<Kvell_Id_Series__c> lock() {
            try {
                if (Test.isRunningTest() && busyInTest) throw new QueryException('Record Currently Unavailable: the record is being modified by another user.');
                return [SELECT Id, Last__c FROM Kvell_Id_Series__c WHERE Key__c = :KEY WITH SYSTEM_MODE FOR UPDATE];
            } catch (QueryException e) {
                if (e.getMessage().contains('Record Currently Unavailable') || e.getMessage().contains('UNABLE_TO_LOCK_ROW')) throw new BusyException();
                throw e;
            }
        }

        Decimal peek() {
            List<Kvell_Id_Series__c> rows = [SELECT Last__c FROM Kvell_Id_Series__c WHERE Key__c = :KEY WITH SYSTEM_MODE LIMIT 1];
            return rows.isEmpty() ? 0 : lastOf(rows[0].Last__c);
        }

        Boolean anyWaiting() {
            return ![SELECT Id FROM Kvell_Teacher__c WHERE Employee_Number__c = null AND Erased__c = false WITH SYSTEM_MODE LIMIT 1].isEmpty();
        }

        Integer left() {
            return [SELECT COUNT() FROM Kvell_Teacher__c WHERE Employee_Number__c = null AND Erased__c = false WITH SYSTEM_MODE];
        }

        void save(List<Kvell_Teacher__c> teachers) {
            if (!teachers.isEmpty()) update as system teachers;
        }

        void save(Id series, Decimal idNumber) {
            Kvell_Id_Series__c row = new Kvell_Id_Series__c(Id = series, Last__c = idNumber);
            update as system row;
        }
    }
}
