/**
 * Where a center moved over to People and access keeps who may do what (docs/engineering/access-salesforce.md, "What is
 * kept"): the access records, one JSON text in the one Kvell_Access__c record, and the access record, a
 * Kvell_Access_Entry__c for each change, only ever added to but when a person is erased (takeNamesOut). No permission set gives anyone a right to either, so this
 * class alone reads and saves them, in system mode and without sharing, for whoever is signed in. It decides nothing
 * about who may, nor who may read the access record: KvellMay answers that. may, opens and counts ask it about whoever is
 * signed in; whoever reads or saves here for anything else must ask it themselves.
 *
 * No center is moved over yet. The one way to move one is moveOver(), which KvellMove alone calls, and nobody can open a move
 * outside a test. A test can also make the record that says so (`openInTest`).
 */
public without sharing class KvellAccessStore {
    /** Someone else is changing access, and Salesforce stopped waiting for them. Nothing was saved. */
    public class BusyException extends Exception {}

    /** The access records aren't there, can't be read, or can't be kept as given: the change is refused as 'unreadable'. Nothing was saved. */
    public class UnreadableException extends Exception {}

    /** What a change is told when each of them comes, wherever it was asked for (BUSY for a DmlException that isTaken too). */
    public static final String BUSY = 'Someone is changing access right now. Please try again in a moment. Nothing was saved.';
    public static final String UNREADABLE = 'That didn\'t go through. Please reload the page and try again. Nothing was saved.';

    private static final String KEY = 'center';
    /** The fields the text is cut across, in order, and the most characters one of them, or an entry, holds. */
    private static final List<SObjectField> BODIES = new List<SObjectField>{ Kvell_Access__c.Body_1__c, Kvell_Access__c.Body_2__c, Kvell_Access__c.Body_3__c, Kvell_Access__c.Body_4__c };
    @TestVisible
    private static Integer most = 131072;
    @TestVisible
    private static final String NOT_BY_HAND = 'Only Kvell itself changes who has access. Nothing was saved.';

    /** What movedOver() found; null until it is asked. */
    @TestVisible
    private static Boolean moved;
    /** The records may, opens and counts ask of, read when one of them is first asked; null when they can't be read too. */
    private static Map<String, Object> known;
    private static Boolean isKnown = false;
    /** Whether each person who asked since those were read is turned off (a transaction has one, a test several). */
    private static Map<String, Boolean> turnedOff = new Map<String, Boolean>();
    /** The record lock() has locked, until save() uses it. */
    private static Id locked;
    /** The place the next entry takes, as it was found under that lock. */
    private static Decimal nextPlace;
    /** True only while this class writes the record, or a new entry, so the triggers let that through. */
    @TestVisible
    private static Boolean saving = false;
    /** True only while takeNamesOut() writes entries over, so their trigger lets that through. */
    private static Boolean takingOut = false;
    /** True only while moveOver() makes the record, so its trigger lets that one through. */
    private static Boolean beginning = false;
    /**
     * Lets a test, and nothing else, past the triggers: to make the record that moves a center over, or to lose it. It is
     * private, so outside this class only test code can set it, and it counts only while a test runs. Nothing here sets it.
     */
    @TestVisible
    private static Boolean openInTest = false;
    @TestVisible
    private static Boolean busyInTest = false;
    /** Has lock() find the first entry's place, as if someone took the next one since; it counts only while a test runs. */
    @TestVisible
    private static Boolean takenInTest = false;
    /** The most entries one call reads, how many at a time, and how much text it stops after: 500 of the usual 300 characters, though one may be 131,072. */
    @TestVisible
    private static Integer mostEntries = 500;
    private static final Integer ENTRIES_AT_A_TIME = 25;
    @TestVisible
    private static Integer mostText = 150000;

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
     * The access question (KvellMay) for whoever is signed in, today at the center: 'no', 'yes' or 'alone'. It holds to this:
     * - ask it only in a center moved over (movedOver); in any other there are no records, and it is no to everything;
     * - the records are read once a transaction, then again after lock() or save(), so a change to access that asks under the
     *   lock is answered on what nobody else can change;
     * - someone turned off is asked about as removed, so it is no to everything: a session may outlast their account being
     *   frozen, and without Kvell Admin another permission set may still let them call Kvell. Looked up as often as the records are.
     */
    public static String may(Map<String, Object> action) {
        Map<String, Object> center = knownNow();
        return KvellMay.may(center, UserInfo.getUserId(), action, KvellAccessNow.day(center));
    }

    /** The same, on the records as they are saved at this moment: for what can't be undone, asked again once nothing is left to wait for. */
    public static String mayNow(Map<String, Object> action) {
        forget();
        return may(action);
    }

    /** Every part whoever is signed in may `open` today, as may would answer for each, with the lists read once. */
    public static Set<String> opens() {
        Map<String, Object> center = knownNow();
        return KvellMay.opens(center, UserInfo.getUserId(), KvellAccessNow.day(center));
    }

    /** Whether whoever is signed in is a user who counts, on a day that can be read: who may add a center's first location. */
    public static Boolean counts() {
        Map<String, Object> center = knownNow();
        return KvellAccessNow.day(center) != null && KvellMay.counting(KvellMay.records(center.get('users'))).containsKey(UserInfo.getUserId());
    }

    /**
     * What whoever is signed in may see of People and access, for its place in the menu: 'all' of it (a super admin), 'one' when they
     * are the only one there is and nothing waits there for them, what they may 'ask' for (someone in charge of a part), or 'none'.
     * As the other doors' load answers it (docs/engineering/access-door.md).
     */
    public static String peopleAndAccess() {
        if (may(new Map<String, Object>{ 'do' => 'runAccess' }) == 'yes') return isOneAdmin(known) ? 'one' : 'all';
        Map<String, Object> center = knownNow();
        return KvellMay.asksFor(center, UserInfo.getUserId(), KvellAccessNow.day(center)).isEmpty() ? 'none' : 'ask';
    }

    /**
     * One department, one person among the users, no request waiting, nobody new who could sign in but those the move left out and the
     * account Kvell's own mail runs as, nothing the move left to do, and nothing of Kvell's a removal left in Salesforce. What the records say is looked at first, so a center with a
     * second person costs no query; the rest is one for the departments, three for who can sign in, and those KvellMove.left makes,
     * with those KvellAccessInSalesforce.left makes only where someone was removed.
     */
    private static Boolean isOneAdmin(Map<String, Object> center) {
        if (!KvellMay.records(center.get('requests')).isEmpty()) return false;
        List<Map<String, Object>> users = KvellMay.records(center.get('users'));
        Map<String, Map<String, Object>> counting = KvellMay.counting(users);
        Set<String> removed = KvellAccessNow.removed(center);
        Set<String> listed = new Set<String>();
        Set<String> persons = new Set<String>();
        for (Map<String, Object> user : users) {
            String id = KvellMay.idOf(user.get('Id'));
            listed.add(id);
            if (removed.contains(id)) continue;
            if (!counting.containsKey(id)) return false; // an entry only that page can say anything of
            persons.add(KvellMay.idOf(user.get('Person')));
        }
        if (persons.size() != 1 || KvellAccessNow.departmentNames().size() != 1) return false;
        Set<String> strangers = KvellAccessNow.known();
        strangers.removeAll(listed);
        if (center.get('leftOut') instanceof List<Object>) {
            for (Object id : (List<Object>) center.get('leftOut')) strangers.remove(KvellMay.idOf(id));
        }
        if (!strangers.isEmpty()) strangers.remove((String) KvellMoveFacts.mailAccount());
        if (!strangers.isEmpty() || !KvellMove.left().isEmpty()) return false;
        // What that page has a "Try again" for. An account still on, or let in by a set that isn't Kvell's, would keep the page there for good.
        for (Object one : KvellAccessInSalesforce.left(KvellAccessNow.accounts(removed)).values()) {
            Map<String, Object> theirs = (Map<String, Object>) one;
            if (theirs.get('sets') == true || theirs.get('shares') == true || theirs.get('group') == true) return false;
        }
        return true;
    }

    /** The records to ask of about whoever is signed in: as read, with that person as removed when they are turned off. */
    private static Map<String, Object> knownNow() {
        if (!isKnown) {
            known = read();
            isKnown = true;
        }
        String me = UserInfo.getUserId();
        if (!turnedOff.containsKey(me)) {
            // Someone who is no user there is refused everything already, so nothing is looked up.
            turnedOff.put(me, known != null && KvellMay.counting(KvellMay.records(known.get('users'))).containsKey(me) && KvellAccessNow.isOff((Id) me));
        }
        return turnedOff.get(me) ? KvellAccessNow.handedOver(known, new Set<String>{ me }) : known;
    }

    /** What is asked next is asked of the records as they are saved by then. */
    @TestVisible
    private static void forget() {
        known = null;
        isKnown = false;
        turnedOff.clear();
    }

    /** For the door, as a change ends: one rolled back let the lock go, and what was read inside it may never have been saved. */
    public static void letGo() {
        locked = null;
        forget();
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
        forget();
        List<Kvell_Access__c> rows;
        try {
            if (Test.isRunningTest() && busyInTest) throw new QueryException('Record Currently Unavailable: the record is being modified by another user.');
            rows = [SELECT Id, Body_1__c, Body_2__c, Body_3__c, Body_4__c FROM Kvell_Access__c WHERE Key__c = :KEY WITH SYSTEM_MODE FOR UPDATE];
        } catch (QueryException e) {
            if (isBusy(e)) throw new BusyException();
            throw e;
        }
        Map<String, Object> center = recordsIn(rows);
        if (center == null) throw new UnreadableException();
        // The highest place held and one more, read here and not in save(): should the lock be let go before the save, whoever
        // changes access in between takes this place, and the save is refused.
        List<Kvell_Access_Entry__c> last = [SELECT Seq__c FROM Kvell_Access_Entry__c WITH SYSTEM_MODE ORDER BY Seq__c DESC LIMIT 1];
        nextPlace = last.isEmpty() ? 0 : last[0].Seq__c + 1;
        if (Test.isRunningTest() && takenInTest) nextPlace = 0;
        locked = rows[0].Id;
        return center;
    }

    /** Whether a query that locks a record failed because someone else holds it. */
    public static Boolean isBusy(QueryException e) {
        return e.getMessage().contains('Record Currently Unavailable') || e.getMessage().contains('UNABLE_TO_LOCK_ROW');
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
        forget();
        if (record == null || center == null) throw new UnreadableException();
        Map<String, Object> kept = center.clone();
        Kvell_Access_Entry__c entry = entryFrom(kept.remove('record'));
        Kvell_Access__c row = new Kvell_Access__c(Id = record);
        putBodies(row, kept);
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

    // ---------- a center moved over ----------

    /**
     * For KvellMove alone, in the one save that moves a center over, under its own lock: makes the access records with these first
     * entries, in order, and reads all of it back. UnreadableException outside that save, whoever calls, when the center is moved over
     * already, or when anything doesn't fit or isn't there exactly as it was made: the caller then puts everything back. What it is given
     * stays as it was.
     */
    public static void moveOver(Map<String, Object> center, List<Object> firstEntries) {
        if (!KvellMove.isSwitching()) throw new UnreadableException();
        locked = null;
        moved = null; // whatever was found before the caller's lock
        forget();
        if (movedOver() || center == null || firstEntries.isEmpty()) throw new UnreadableException();
        Map<String, Object> kept = center.clone();
        kept.remove('record');
        Kvell_Access__c row = new Kvell_Access__c(Key__c = KEY);
        putBodies(row, kept);
        List<Kvell_Access_Entry__c> entries = new List<Kvell_Access_Entry__c>();
        for (Object one : firstEntries) {
            Kvell_Access_Entry__c entry = entryFrom(new List<Object>{ one });
            entry.Seq__c = entries.size();
            entries.add(entry);
        }
        beginning = true;
        saving = true;
        try {
            insert as system row;
            insert as system entries;
        } finally {
            saving = false;
            beginning = false;
            moved = null; // asked again: it is there now, or the caller is putting it back
        }
        Boolean same = true;
        Kvell_Access__c saved = [SELECT Body_1__c, Body_2__c, Body_3__c, Body_4__c FROM Kvell_Access__c WHERE Id = :row.Id WITH SYSTEM_MODE];
        for (SObjectField body : BODIES) same = same && isSameText((String) row.get(body), (String) saved.get(body));
        List<Kvell_Access_Entry__c> there = [SELECT Body__c FROM Kvell_Access_Entry__c WITH SYSTEM_MODE ORDER BY Seq__c];
        same = same && there.size() == entries.size();
        for (Integer i = 0; same && i < entries.size(); i++) same = isSameText(entries[i].Body__c, there[i].Body__c);
        if (!same) throw new UnreadableException();
    }

    /** The very same text, capitals too, or both nothing. */
    private static Boolean isSameText(String one, String other) {
        return String.isEmpty(one) || String.isEmpty(other) ? String.isEmpty(one) && String.isEmpty(other) : one.equals(other);
    }

    /** For the record's trigger alone: whether moveOver() is what is making it. */
    public static Boolean isBeginning() {
        return beginning;
    }

    /** After a wait for KvellMove's lock, or a save put back: whether the center is moved over is asked again. */
    public static Boolean movedOverByNow() {
        moved = null;
        forget();
        return movedOver();
    }

    // ---------- a person erased ----------

    /** What an erasure takes out of a text: only it knows the names it looks for (KvellErase). */
    public interface TakesOut {
        String takeOut(String text);
    }

    /**
     * For an erasure alone (KvellErase, which has asked who may), under a lock() of its own: these names taken out of the only
     * places here that hold words someone typed, a position's Title and a part's Name, and of the entries that copied them.
     * It is the one time an entry is changed: its Body__c, those two fields and nothing else in it. Answers the records as they
     * are then. UnreadableException without a lock, or when something would no longer fit.
     */
    public static Map<String, Object> takeNamesOut(TakesOut names) {
        Id record = locked;
        locked = null;
        if (record == null) throw new UnreadableException();
        Map<String, Object> center = recordsIn([SELECT Id, Body_1__c, Body_2__c, Body_3__c, Body_4__c FROM Kvell_Access__c WHERE Id = :record WITH SYSTEM_MODE]);
        if (center == null) throw new UnreadableException();
        Boolean inParts = takenFrom(center.get('parts'), 'Name', names);
        Boolean inPositions = takenFrom(center.get('positions'), 'Title', names);
        if (inParts || inPositions) {
            Map<String, Object> kept = center.clone();
            kept.remove('record');
            Kvell_Access__c row = new Kvell_Access__c(Id = record);
            putBodies(row, kept);
            saving = true;
            try {
                update as system row;
            } finally {
                saving = false;
            }
        }
        List<Kvell_Access_Entry__c> changed = new List<Kvell_Access_Entry__c>();
        for (Kvell_Access_Entry__c entry : [SELECT Id, Body__c FROM Kvell_Access_Entry__c WHERE What__c IN ('addedPosition', 'removedPart', 'moved') WITH SYSTEM_MODE]) {
            Object held = entryIn(entry);
            if (!(held instanceof Map<String, Object>)) continue;
            Map<String, Object> fields = (Map<String, Object>) held;
            String what = KvellMay.idOf(fields.get('What'));
            Boolean took = false;
            if ('removedPart'.equals(what)) took = takenFrom(new List<Object>{ fields }, 'Name', names);
            else if ('addedPosition'.equals(what)) took = takenFrom(new List<Object>{ fields }, 'Title', names);
            else if ('moved'.equals(what)) took = takenFrom(fields.get('Parts'), 'Name', names);
            else continue;
            if (!'addedPosition'.equals(what) && takenFrom(fields.get('Positions'), 'Title', names)) took = true;
            if (!took) continue;
            String body = JSON.serialize(fields);
            if (body.length() > most) throw new UnreadableException();
            changed.add(new Kvell_Access_Entry__c(Id = entry.Id, Body__c = body));
        }
        if (changed.isEmpty()) return center;
        takingOut = true;
        try {
            update as system changed;
        } finally {
            takingOut = false;
        }
        return center;
    }

    /** These names taken out of one field of each record in a list, changed in place; whether any was. Anything that is no list, record or text is left as it is. */
    private static Boolean takenFrom(Object held, String field, TakesOut names) {
        Boolean took = false;
        for (Map<String, Object> one : KvellMay.records(held)) {
            Object was = one.get(field);
            if (!(was instanceof String)) continue;
            String now = names.takeOut((String) was);
            if (now.equals((String) was)) continue;
            one.put(field, now);
            took = true;
        }
        return took;
    }

    /** For the entries' trigger alone: whether takeNamesOut() is what is changing them. */
    public static Boolean isTakingOut() {
        return takingOut;
    }

    /** Whether save() was refused because someone else's entry has the place its own was to take: a change to tell BUSY of. */
    public static Boolean isTaken(DmlException e) {
        return e.getNumDml() > 0 && e.getDmlType(0) == StatusCode.DUPLICATE_VALUE;
    }

    // ---------- the access record, read ----------

    /**
     * The entries just before this place in the access record, or its last ones for null: { from, record }, `record` in the record's
     * order and `from` the place of its first, null when there is none. At most 500, fewer when they are long, so ask again from `from`
     * for those before. Each is as it was made; one that isn't JSON is null, in its place.
     */
    public static Map<String, Object> entriesBefore(Integer place) {
        List<Object> newestFirst = new List<Object>();
        Integer oldest = place == null ? 999999999 : place;
        Integer length = 0;
        Boolean more = true;
        while (more) {
            List<Kvell_Access_Entry__c> some = [SELECT Seq__c, Body__c FROM Kvell_Access_Entry__c WHERE Seq__c < :oldest WITH SYSTEM_MODE ORDER BY Seq__c DESC LIMIT :ENTRIES_AT_A_TIME];
            more = some.size() == ENTRIES_AT_A_TIME;
            for (Kvell_Access_Entry__c entry : some) {
                length += KvellText.lengthOf(entry.Body__c);
                if (newestFirst.size() == mostEntries || (length > mostText && !newestFirst.isEmpty())) {
                    more = false;
                    break;
                }
                newestFirst.add(entryIn(entry));
                oldest = entry.Seq__c.intValue();
            }
        }
        List<Object> found = new List<Object>();
        for (Integer i = newestFirst.size() - 1; i >= 0; i--) found.add(newestFirst[i]);
        return new Map<String, Object>{ 'from' => found.isEmpty() ? null : oldest, 'record' => found };
    }

    /** How many entries there are in all. */
    public static Integer entries() {
        return [SELECT COUNT() FROM Kvell_Access_Entry__c WITH SYSTEM_MODE];
    }

    /** The places of every entry that made someone a super admin by a decision marked alone, however old. */
    public static List<Integer> madeAlone() {
        List<Integer> places = new List<Integer>();
        for (Kvell_Access_Entry__c entry : [SELECT Seq__c FROM Kvell_Access_Entry__c WHERE Alone__c = true WITH SYSTEM_MODE ORDER BY Seq__c]) places.add(entry.Seq__c.intValue());
        return places;
    }

    /** Every entry that removed someone by one of these sign-ins, in the record's order. */
    public static List<Map<String, Object>> removalsOf(Set<String> signIns) {
        List<Map<String, Object>> found = new List<Map<String, Object>>();
        if (signIns.isEmpty()) return found;
        for (Kvell_Access_Entry__c entry : [SELECT Body__c FROM Kvell_Access_Entry__c WHERE What__c = 'removed' AND User__c IN :signIns WITH SYSTEM_MODE ORDER BY Seq__c]) {
            Object held = entryIn(entry);
            if (held instanceof Map<String, Object>) found.add((Map<String, Object>) held);
        }
        return found;
    }

    private static Object entryIn(Kvell_Access_Entry__c entry) {
        try {
            return JSON.deserializeUntyped(entry.Body__c);
        } catch (Exception e) {
            return null; // changed by someone past Kvell: nothing in it can be known
        }
    }

    // ---------- what was found of Salesforce ----------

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

    /** When keepFound was last told that every department's shares were right; null when never. */
    public static Datetime sharesAt() {
        for (Kvell_Access__c row : [SELECT Shares_At__c FROM Kvell_Access__c WHERE Key__c = :KEY WITH SYSTEM_MODE]) return row.Shares_At__c;
        return null;
    }

    /**
     * For the two objects' triggers alone: refuses these rows, whoever saves them, a system administrator too. Only this class
     * gets through, and only with what it does (`isOurs`): the record made by moveOver(), a change to it, a new entry, or an entry
     * written over by takeNamesOut(). So deleting or restoring the record, or an entry, is refused always.
     */
    public static void guard(List<SObject> rows, Boolean isOurs) {
        if ((saving || takingOut) && isOurs) return;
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

    /** These records as text, cut across the row's fields; UnreadableException when they don't fit. */
    private static void putBodies(Kvell_Access__c row, Map<String, Object> kept) {
        List<String> pieces = cut(JSON.serialize(kept));
        for (Integer i = 0; i < BODIES.size(); i++) row.put(BODIES[i], i < pieces.size() ? pieces[i] : null);
    }

    /** The one entry a change made, ready to add but for its place. */
    @TestVisible
    private static Kvell_Access_Entry__c entryFrom(Object made) {
        List<Object> entries = made instanceof List<Object> ? (List<Object>) made : new List<Object>();
        if (entries.size() != 1 || !(entries[0] instanceof Map<String, Object>)) throw new UnreadableException();
        Map<String, Object> entry = (Map<String, Object>) entries[0];
        String body = JSON.serialize(entry);
        if (body.length() > most) throw new UnreadableException();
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
     * The text in pieces that fit the fields, in order, at most as many as there are (KvellMove has as many, as long). Salesforce may trim white space at a field's ends, and half an emoji
     * is no character, so a cut is moved back until the characters on both sides of it are plain ones.
     */
    public static List<String> cut(String text) {
        List<String> pieces = new List<String>();
        Integer start = 0;
        while (start < text.length()) {
            Integer finish = Math.min(start + most, text.length());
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
