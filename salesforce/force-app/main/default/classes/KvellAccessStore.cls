/**
 * Where a center moved over to People and access keeps who may do what (docs/engineering/access-salesforce.md, "What is
 * kept"): the access records, one JSON text in the one Kvell_Access__c record, and the access record, a
 * Kvell_Access_Entry__c for each change, only ever added to. No permission set gives anyone a right to either, so this
 * class alone reads and saves them, in system mode and without sharing, for whoever is signed in. It decides nothing
 * about who may: KvellMay answers that, and whoever calls this must ask it.
 *
 * No center is moved over yet, and nothing here can move one: only a test can make the record that says so (`openInTest`).
 */
public without sharing class KvellAccessStore {
    /** Someone else is changing access, and Salesforce stopped waiting for them. Nothing was saved. */
    public class BusyException extends Exception {}

    /** The access records aren't there, can't be read, or can't be kept as given: the change is refused as 'unreadable'. Nothing was saved. */
    public class UnreadableException extends Exception {}

    private static final String KEY = 'center';
    /** The fields the text is cut across, in order, and the most characters one of them, or an entry, holds. */
    private static final List<SObjectField> BODIES = new List<SObjectField>{ Kvell_Access__c.Body_1__c, Kvell_Access__c.Body_2__c, Kvell_Access__c.Body_3__c, Kvell_Access__c.Body_4__c };
    private static final Integer MOST = 131072;
    @TestVisible
    private static final String NOT_BY_HAND = 'Only Kvell itself changes who has access. Nothing was saved.';

    /** What movedOver() found; null until it is asked. */
    @TestVisible
    private static Boolean moved;
    /** The record lock() has locked, until save() uses it. */
    private static Id locked;
    /** The place the next entry takes, as it was found under that lock. */
    private static Decimal nextPlace;
    /** True only while save() or keepFound() writes, so the triggers let that through. */
    @TestVisible
    private static Boolean saving = false;
    /**
     * Lets a test, and nothing else, past the triggers: to make the record that moves a center over, or to lose it. It is
     * private, so outside this class only test code can set it, and it counts only while a test runs. Nothing here sets it.
     */
    @TestVisible
    private static Boolean openInTest = false;
    @TestVisible
    private static Boolean busyInTest = false;

    /**
     * Whether the center is moved over: its record is there, or any entry is (a record lost some way the triggers didn't
     * see never opens a center again). The only place that decides. Asked once a transaction, two small queries at most.
     */
    public static Boolean movedOver() {
        if (moved == null) {
            moved = ![SELECT Id FROM Kvell_Access__c WITH SYSTEM_MODE LIMIT 1].isEmpty()
                || ![SELECT Id FROM Kvell_Access_Entry__c WITH SYSTEM_MODE LIMIT 1].isEmpty();
        }
        return moved;
    }

    /**
     * The access records as they are saved now, read again at each call and without waiting for anyone, with `record` empty.
     * Null when there are none or they can't be read, which KvellMay answers with a no to everything.
     */
    public static Map<String, Object> read() {
        return recordsIn([SELECT Body_1__c, Body_2__c, Body_3__c, Body_4__c FROM Kvell_Access__c WHERE Key__c = :KEY WITH SYSTEM_MODE]);
    }

    /**
     * The same, holding everyone else's change to access back until this transaction ends. Call it before any other lock,
     * and before anything a change is decided on is read. Never null: BusyException when someone else holds it, and
     * UnreadableException when there is no record to lock or it can't be read, so no change is made on what isn't known.
     */
    public static Map<String, Object> lock() {
        locked = null;
        List<Kvell_Access__c> rows;
        try {
            if (Test.isRunningTest() && busyInTest) throw new QueryException('Record Currently Unavailable: the record is being modified by another user.');
            rows = [SELECT Id, Body_1__c, Body_2__c, Body_3__c, Body_4__c FROM Kvell_Access__c WHERE Key__c = :KEY WITH SYSTEM_MODE FOR UPDATE];
        } catch (QueryException e) {
            if (e.getMessage().contains('Record Currently Unavailable') || e.getMessage().contains('UNABLE_TO_LOCK_ROW')) throw new BusyException();
            throw e;
        }
        Map<String, Object> center = recordsIn(rows);
        if (center == null) throw new UnreadableException();
        // The highest place held and one more, read here and not in save(): should the lock be let go before the save, whoever
        // changes access in between takes this place, and the save is refused.
        List<Kvell_Access_Entry__c> last = [SELECT Seq__c FROM Kvell_Access_Entry__c WITH SYSTEM_MODE ORDER BY Seq__c DESC LIMIT 1];
        nextPlace = last.isEmpty() ? 0 : last[0].Seq__c + 1;
        locked = rows[0].Id;
        return center;
    }

    /**
     * Saves the records after one change, as KvellMayChange answers them: `record` holds that change's one entry, which is
     * added to the access record, and everything else is kept exactly as given. Both are saved or neither is. Each save
     * needs a lock() of its own just before it; without one, or with anything that can't be kept whole, UnreadableException.
     * Salesforce lets the lock go at a rollback past lock() and at a callout, and this class isn't told: a caller that does
     * either must lock again, and decide again on what that reads. If it doesn't and someone else's change was saved in
     * between, their entry has this one's place, and Salesforce refuses the save (DmlException). What it is given stays as it was.
     */
    public static void save(Map<String, Object> center) {
        Id record = locked;
        locked = null;
        if (record == null || center == null) throw new UnreadableException();
        Map<String, Object> kept = center.clone();
        Kvell_Access_Entry__c entry = entryFrom(kept.remove('record'));
        List<String> pieces = cut(JSON.serialize(kept));
        Kvell_Access__c row = new Kvell_Access__c(Id = record);
        for (Integer i = 0; i < BODIES.size(); i++) row.put(BODIES[i], i < pieces.size() ? pieces[i] : null);
        entry.Seq__c = nextPlace;

        Savepoint asItWas = Database.setSavepoint();
        saving = true;
        try {
            update as system row;
            insert as system entry;
        } catch (Exception e) {
            Database.rollback(asItWas);
            throw e;
        } finally {
            saving = false;
        }
    }

    /**
     * Keeps, beside the records and never touching them, when every department's shares were last right, and who Salesforce
     * was last found to show too much (KvellAccessJob); one that is null stays as it was. It says nothing about who may, so
     * it takes no lock and adds no entry. With no record there is nowhere to keep it, and nothing is saved.
     */
    public static void keepFound(Datetime sharesAt, String seenPast) {
        for (Kvell_Access__c row : [SELECT Id FROM Kvell_Access__c WHERE Key__c = :KEY WITH SYSTEM_MODE]) {
            if (sharesAt != null) row.Shares_At__c = sharesAt;
            if (seenPast != null) row.Seen_Past__c = seenPast;
            saving = true;
            try {
                update as system row;
            } finally {
                saving = false;
            }
        }
    }

    /** What keepFound last kept of who Salesforce shows too much; null when there is none. */
    public static String seenPast() {
        for (Kvell_Access__c row : [SELECT Seen_Past__c FROM Kvell_Access__c WHERE Key__c = :KEY WITH SYSTEM_MODE]) return row.Seen_Past__c;
        return null;
    }

    /**
     * For the two objects' triggers alone: refuses these rows, whoever saves them, a system administrator too. Only save()
     * and keepFound() get through, and only with what they do (`isOurs`): a change to the record, or a new entry. So making, deleting or
     * restoring the record, and changing, deleting or restoring an entry, are refused always.
     */
    public static void guard(List<SObject> rows, Boolean isOurs) {
        if (saving && isOurs) return;
        if (Test.isRunningTest() && openInTest) return;
        for (SObject row : rows) row.addError(NOT_BY_HAND);
    }

    /** The records in the one row's text; null when there is no row, or its text isn't one JSON object. */
    private static Map<String, Object> recordsIn(List<Kvell_Access__c> rows) {
        if (rows.isEmpty()) return null;
        String text = '';
        for (SObjectField body : BODIES) {
            String piece = (String) rows[0].get(body);
            if (piece != null) text += piece;
        }
        if (text.length() == 0) return null;
        Object held;
        try {
            held = JSON.deserializeUntyped(text);
        } catch (Exception e) {
            return null; // not JSON: nothing in it can be known
        }
        if (!(held instanceof Map<String, Object>)) return null;
        Map<String, Object> center = (Map<String, Object>) held;
        center.put('record', new List<Object>());
        return center;
    }

    /** The one entry a change made, ready to add but for its place. */
    private static Kvell_Access_Entry__c entryFrom(Object made) {
        List<Object> entries = made instanceof List<Object> ? (List<Object>) made : new List<Object>();
        if (entries.size() != 1 || !(entries[0] instanceof Map<String, Object>)) throw new UnreadableException();
        Map<String, Object> entry = (Map<String, Object>) entries[0];
        String body = JSON.serialize(entry);
        if (body.length() > MOST) throw new UnreadableException();
        Object alone = entry.get('Alone');
        return new Kvell_Access_Entry__c(
            Body__c = body, What__c = copyOf(entry.get('What'), 40), User__c = copyOf(entry.get('User'), 18),
            Alone__c = 'approved'.equals(KvellMay.idOf(entry.get('What'))) && 'super'.equals(KvellMay.idOf(entry.get('Want'))) && alone instanceof Boolean && (Boolean) alone
        );
    }

    /** Text to find an entry by, or null for anything that isn't text or doesn't fit: Body__c has it all the same. */
    private static String copyOf(Object value, Integer longest) {
        String text = KvellMay.idOf(value);
        return text == null || text.length() > longest ? null : text;
    }

    /**
     * The text in pieces that fit the fields, in order. Salesforce may trim white space at a field's ends, and half an emoji
     * is no character, so a cut is moved back until the characters on both sides of it are plain ones.
     */
    private static List<String> cut(String text) {
        List<String> pieces = new List<String>();
        Integer start = 0;
        while (start < text.length()) {
            Integer finish = Math.min(start + MOST, text.length());
            if (finish < text.length()) {
                while (finish > start && !(isPlain(text.charAt(finish - 1)) && isPlain(text.charAt(finish)))) finish--;
            }
            if (finish == start || pieces.size() == BODIES.size()) throw new UnreadableException();
            pieces.add(text.substring(start, finish));
            start = finish;
        }
        return pieces;
    }

    /** A letter, digit or mark of plain ASCII: never white space, nor half of anything. */
    private static Boolean isPlain(Integer character) {
        return character > 32 && character < 127;
    }
}
