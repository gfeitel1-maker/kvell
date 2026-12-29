/**
 * Kvell's one door for changes (docs/protocol/history.md, HIST). Every save a screen makes comes
 * here as one change: its steps run in order, all or nothing, under a savepoint, as the signed-in
 * admin (user mode, with sharing), and the history entry is written in the same save (R16). A
 * change carries when the admin's records were read (`seen`); a record someone saved after that is
 * never overwritten: the change is refused, naming who and when, with nothing saved (D93). Undo
 * applies the opposite of an entry through the same door (R15).
 *
 * A change happens at one location (D119, D126): the one it carries (`location`), or the only one
 * there is. What it makes is stamped with that location and its history entry belongs to it; a step
 * that touches or names a record of another location refuses the whole change (stay, HIST-21).
 *
 * Every answer is a map the screen reads: { ok: true, entryId, ids, said? } or { ok: false, kind,
 * message }, where kind is 'refused' (plain words, nothing saved), 'changed' (someone saved since,
 * nothing saved) or 'problem' (something Kvell can't explain, logged under a support code that the
 * message ends with). Nothing is thrown, so the support log survives the rollback.
 */
public with sharing class KvellDoor {
    /** A refusal in plain words: nothing is saved. */
    public class RefusalException extends Exception {}
    /** Someone saved a record after the admin read it (D93): nothing is saved. */
    public class ChangedSinceException extends Exception {}

    /** The objects a change may write. History and the support log are written only by the door itself. */
    private static final Set<String> OBJECTS = new Set<String>{
        'Kvell_Center__c', 'Kvell_Age_Group__c', 'Kvell_Room__c', 'Kvell_Room_Age_Group__c', 'Kvell_Daily_Count__c',
        'Kvell_Teacher__c', 'Kvell_Usual_Block__c', 'Kvell_Absence__c', 'Kvell_Cover__c', 'Kvell_Special_Day__c',
        'Kvell_Special_Day_Room__c', 'Kvell_Request__c', 'Kvell_Message__c', 'Kvell_Override__c',
        'Kvell_Program__c', 'Kvell_Program_Day__c', 'Kvell_Message_Template__c', 'Kvell_Calendar_Event__c', 'Kvell_Day_Change__c', 'Kvell_Meeting__c'
    };
    private static final Set<String> AREAS = new Set<String>{ 'Covers', 'Absences', 'Schedules', 'Rooms', 'Teachers', 'Setup', 'Requests', 'Messages' };
    private static final Set<String> ACTIONS = new Set<String>{ 'Added', 'Changed', 'Removed', 'Sent', 'Undone' };
    private static final Integer RECORDS_LENGTH = 131072;

    @TestVisible
    private static Boolean failInTest = false; // lets a test meet a problem Kvell can't explain

    private static Id here; // the location this change is at
    private static String hereZone; // its time zone, as arrive found it
    private static Set<Id> atHome = new Set<Id>(); // records already found to be there

    /** One change from a screen, as JSON: { label, area, action, from, group, seen, words, steps }, { undo, words }, { erase, name, seen, location, jobs } (HIST-25; `jobs`, those shown of someone with several, DATA-82) or, in a center moved over, { taken, seen, location } (DATA-76). */
    public static Map<String, Object> apply(String changeJson) {
        Map<String, Object> change;
        try {
            change = (Map<String, Object>) JSON.deserializeUntyped(changeJson);
        } catch (Exception e) {
            return answer('refused', 'That didn\'t go through. Please reload the page and try again.');
        }
        // The center's words are read from its record; those the screen sent fill in only a term it has no word for.
        KvellAnswers.wordsSent(change.get('words') instanceof Map<String, Object> ? (Map<String, Object>) change.get('words') : null);
        String label = String.isBlank((String) change.get('label')) ? 'A change' : (String) change.get('label');
        // Every change is kept in the history, so someone who can't write it can't change anything (ACCESS-5).
        if (!Schema.SObjectType.Kvell_Change__c.isCreateable()) return answer('refused', KvellAnswers.NO_ACCESS);
        here = null;
        atHome.clear();
        KvellIdNumbers.reset(); // what an earlier change read of the ID numbers is not this one's (DATA-64)
        KvellElsewhere.forget(); // nor of who has several jobs
        Savepoint sp = Database.setSavepoint();
        try {
            KvellAnswers.at(null);
            if (Test.isRunningTest() && failInTest) throw new NullPointerException();
            Map<String, Object> result = change.get('undo') != null ? undo((String) change.get('undo'), (String) change.get('location'))
                : change.get('erase') != null ? erase(change)
                : change.get('taken') != null && KvellAccessStore.movedOver() ? keepTaken(change) : run(change, label);
            result.put('ok', true);
            return result;
        } catch (RefusalException e) {
            Database.rollback(sp);
            return answer('refused', e.getMessage());
        } catch (ChangedSinceException e) {
            Database.rollback(sp);
            return answer('changed', e.getMessage());
        } catch (DmlException e) {
            Database.rollback(sp);
            return answer('refused', KvellAnswers.refusedSave(e)); // a validation rule's own words, not Salesforce's wrapper (ACT-7)
        } catch (Exception e) {
            Database.rollback(sp);
            if (KvellAnswers.isAccess(e)) return answer('refused', KvellAnswers.NO_ACCESS);
            Map<String, Object> problem = KvellAnswers.problem(label, e, 'Something went wrong, and nothing was saved.');
            problem.remove('code'); // a screen's answer is { ok, kind, message }: the code ends the message
            return problem;
        } finally {
            KvellAccessStore.letGo();
        }
    }

    private static Map<String, Object> answer(String kind, String message) {
        return KvellAnswers.answer(kind, message);
    }

    // ---------- a change ----------

    /** Whether any of these steps says who opens a location, adds one or removes one. */
    private static Boolean changesWhoOpens(List<Object> steps) {
        for (Object raw : steps) {
            Map<String, Object> step = (Map<String, Object>) raw;
            Object op = step.get('op');
            if (op == 'whoOpens' || op == 'removeLocation' || (op == 'create' && step.get('o') == 'Kvell_Center__c')) return true;
        }
        return false;
    }

    private static Map<String, Object> run(Map<String, Object> change, String label) {
        Datetime seen = parseSeen(change.get('seen'));
        takenOff.clear();
        forgetShared();
        List<Object> steps = change.get('steps') instanceof List<Object> ? (List<Object>) change.get('steps') : new List<Object>();
        if (steps.isEmpty()) throw new RefusalException('There was nothing to save.');
        Map<String, Object> first = (Map<String, Object>) steps[0];
        // While the center is being moved over nobody changes who opens a location, adds one or removes one: that lock comes before even the next.
        if (changesWhoOpens(steps)) KvellMove.refuseWhileMoving();
        // Adding or removing a location changes access too, moved over: that lock is taken before anything else is read or locked.
        if (first.get('op') == 'removeLocation' || (first.get('op') == 'create' && first.get('o') == 'Kvell_Center__c')) KvellAccessParts.hold('Nothing was saved.');
        // A change that begins by adding a location happens at the new one (create).
        if (first.get('op') != 'create' || first.get('o') != 'Kvell_Center__c') arrive((String) change.get('location'), 'Nothing was saved.');
        else mayBegin((String) change.get('location'));
        stay(steps, 'Nothing was saved.');
        forNobodyErased(steps);
        standInsWhole(steps);
        if (isFile((String) change.get('group'))) onlyOpening(steps);
        if (first.get('op') == 'removeLocation') {
            Boolean gone = removeLocation(first, steps.size(), seen);
            return new Map<String, Object>{ 'ids' => new Map<String, Object>(), 'more' => !gone }; // its history went with it
        }
        // DATA-64: a change that makes, types or numbers a teacher's number locks the center's one series record first, before its first step.
        if (touchesNumbers(steps)) numbersLocked();
        numberLegacy(); // DATA-66: teachers with no ID number are numbered before anything else is saved
        List<Map<String, Object>> touched = new List<Map<String, Object>>();
        Map<String, Id> made = new Map<String, Id>(); // a step's ref -> the record it made
        // Steps of one kind next to each other go together (Salesforce's limits on one save, HIST-2).
        List<Map<String, Object>> together = new List<Map<String, Object>>();
        String togetherKind = null;
        Set<String> making = new Set<String>(); // "@ref" of each record this change makes
        Set<String> linked = new Set<String>(); // the parents a links step has named
        for (Object raw : steps) {
            Map<String, Object> step = (Map<String, Object>) raw;
            String op = (String) step.get('op');
            if (op == 'links' && nothingToLink(step, making, linked)) continue;
            if (op == 'links') linked.add(String.valueOf(step.get('parent')));
            if (op == 'create' && step.get('ref') != null) making.add('@' + step.get('ref'));
            String kind = kindTogether(step);
            if (kind != null && kind == togetherKind && fitsWith(step, together)) {
                together.add(step);
                continue;
            }
            touched.addAll(doTogether(together, seen, made));
            together = new List<Map<String, Object>>();
            togetherKind = kind;
            if (kind != null) {
                together.add(step);
                continue;
            }
            Integer already = touched.size();
            if (op == 'cover') touched.add(cover(step, seen, made));
            else if (op == 'create') touched.add(create(step, made));
            else if (op == 'fill') touched.addAll(fill(step, (String) change.get('group'), made));
            else if (op == 'update') {
                if (step.get('o') == 'Kvell_Program_Day__c') touched.addAll(programDayChanged(step, seen, made));
                touched.add(changeRecord(step, seen, made));
            }
            else if (op == 'delete') touched.addAll(remove(step, seen, made));
            else if (op == 'links') touched.addAll(links(step, seen, made));
            else if (op == 'whoOpens') {
                Map<String, Object> done = whoOpens(step, seen);
                touched.add(done);
                // HIST-24: known only here, where who owned it is looked up.
                if (((Map<String, Object>) done.get('after')).containsKey('owner')) label += ', and took over as its owner';
            }
            else throw new RefusalException('That change couldn\'t be made. Nothing was saved.');
            // IMPORT-15: what an import's row made or changed keeps the file and row it came from.
            if (step.get('from') instanceof String) {
                for (Integer i = already; i < touched.size(); i++) touched[i].put('from', KvellText.shorten((String) step.get('from'), 200));
            }
        }
        touched.addAll(doTogether(together, seen, made));
        stay(touched, 'Nothing was saved.'); // what the steps took with them, too
        KvellIdNumbers.flush(); // DATA-64: the last number made, kept in the series' record, never on a location
        String told = KvellElsewhere.toldOf(touched, seen);
        if (told != null) throw new ChangedSinceException('The times ' + told + ' can be here changed since you opened it. Nothing was saved.');
        Id entryId = log(here, label, (String) change.get('area'), (String) change.get('action'), (String) change.get('group'), touched, null,
            change.get('from') instanceof String ? (String) change.get('from') : null);
        detailsToEveryJob(touched, seen);
        Map<String, Object> ids = new Map<String, Object>();
        for (String ref : made.keySet()) ids.put(ref, made.get(ref));
        return new Map<String, Object>{ 'entryId' => entryId, 'ids' => ids };
    }

    // ---------- when a job takes someone (DATA-76) ----------

    /**
     * The times of people joined here, worked out again by a browser from records read at `seen`: refused, all of them, when anything here
     * changed since. It leaves no line in the history: nobody did anything.
     */
    private static Map<String, Object> keepTaken(Map<String, Object> change) {
        Datetime seen = parseSeen(change.get('seen'));
        arrive((String) change.get('location'), 'Nothing was saved.');
        Boolean isKept;
        try {
            isKept = KvellElsewhere.keep(here, change.get('taken'));
        } catch (QueryException e) {
            if (!isBusy(e)) throw e;
            isKept = false;
        }
        // Asked with those records held: a change that comes after this waits for them, then marks them again.
        Id me = UserInfo.getUserId();
        if (!isKept || ![
            SELECT Id FROM Kvell_Change__c WHERE Center__c = :here AND (CreatedDate > :seen OR (CreatedDate = :seen AND CreatedById != :me)) WITH USER_MODE LIMIT 1
        ].isEmpty()) throw new RefusalException('These times couldn\'t be kept. Nothing was saved.');
        return new Map<String, Object>();
    }

    // ---------- one location (D126, HIST-21) ----------

    /**
     * The location a change is at: the one it names, which the admin must be able to open, else the
     * only one. With several and none named (a tab left open since before there were several) it is
     * refused, never guessed.
     */
    private static void arrive(String named, String nothing) {
        List<Kvell_Center__c> all = KvellLocations.all();
        Kvell_Center__c found = String.isBlank(named) ? KvellLocations.only(all) : KvellLocations.named(all, named);
        if (found == null && KvellLocations.noneToOpen(all) && String.isBlank(named)) {
            throw new RefusalException(KvellLocations.NONE_TO_OPEN + ' ' + nothing);
        }
        if (found == null && all.isEmpty() && !KvellLocations.any()) {
            throw new RefusalException('Please set up your center first, in Setup. ' + nothing);
        }
        if (found == null && String.isBlank(named)) {
            throw new RefusalException('That didn\'t go through. Please reload the page and try again. ' + nothing);
        }
        if (found == null) {
            throw new RefusalException('That ' + word('location', 'location') + ' isn\'t available. Please reload the page. ' + nothing);
        }
        here = found.Id;
        hereZone = KvellLocations.zoneOf(found);
        KvellAnswers.at(here);
    }

    /**
     * ACCESS-47, HIST-22: a location is begun from one the admin can open, or, naming none, only when
     * there is no location at all: so someone let out of their last one never begins another from what
     * their tab still holds, and a first setup left open never makes a second. Moved over, only a user who counts begins one.
     */
    private static void mayBegin(String named) {
        if (KvellAccessStore.movedOver() && !KvellAccessStore.counts()) throw new RefusalException(KvellLocations.NONE_TO_OPEN + ' Nothing was saved.');
        List<Kvell_Center__c> all = KvellLocations.all();
        if (String.isBlank(named) ? KvellLocations.any() : KvellLocations.named(all, named) == null) {
            throw new RefusalException(KvellLocations.noneToOpen(all) ? KvellLocations.NONE_TO_OPEN + ' Nothing was saved.'
                : 'That didn\'t go through. Please reload the page and try again. Nothing was saved.');
        }
    }

    /** ACCESS-43: who may open this location, changed by a Kvell Overseer alone (KvellAccess); moved over, by nobody here. */
    private static Map<String, Object> whoOpens(Map<String, Object> step, Datetime seen) {
        if (KvellAccessStore.movedOver()) throw new RefusalException(KvellAccess.IN_PEOPLE + ' Nothing was saved.');
        Id id = idOf(step);
        if (id != here) throw new RefusalException('That belongs to another ' + word('location', 'location') + '. Nothing was saved.');
        SObject current = locked('Kvell_Center__c', id, new List<String>(), name(step, 'It'), 'Nothing was saved.');
        if (savedSince(current, seen)) throw new ChangedSinceException(changedText(current, name(step, 'It'), 'Nothing was saved.'));
        Map<String, Object> done = KvellAccess.change(id, step);
        return entry('Kvell_Center__c', id, 'whoOpens', name(step, 'It'), (Map<String, Object>) done.get('before'), (Map<String, Object>) done.get('after'));
    }

    /**
     * ACCESS-48: an empty location, or one this admin opened from a Kvell file and nobody has changed
     * since, removed, on its own, never the only one the admin can open. False: ask again, there is more to remove.
     * Moved over, its part goes in the call that deletes it, just before, and one with another part under it is refused (KvellAccessParts).
     */
    private static Boolean removeLocation(Map<String, Object> step, Integer steps, Datetime seen) {
        Id id = idOf(step);
        if (steps > 1 || id != here) throw new RefusalException('A ' + word('location', 'location') + ' is removed on its own. Nothing was saved.');
        if (KvellLocations.all().size() < 2) {
            throw new RefusalException('You can\'t remove your only ' + word('location', 'location') + '.');
        }
        if (!KvellLocations.openTo(new Set<Id>{ UserInfo.getUserId() }).contains(id)) throw new RefusalException(KvellAnswers.NO_ACCESS);
        SObject current = locked('Kvell_Center__c', id, new List<String>{ 'Name' }, name(step, 'It'), 'Nothing was saved.');
        if (savedSince(current, seen)) throw new ChangedSinceException(changedText(current, name(step, 'It'), 'Nothing was saved.'));
        // What was set up there since (an age group, a special day) goes too, so it counts as a change to it (HIST-3).
        Id me = UserInfo.getUserId();
        for (Kvell_Change__c since : [
            SELECT Id, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name FROM Kvell_Change__c
            WHERE Center__c = :id AND (CreatedDate > :seen OR (CreatedDate = :seen AND CreatedById != :me)) WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 1
        ]) throw new ChangedSinceException(changedText(since, name(step, 'It'), 'Nothing was saved.'));
        Boolean ready = KvellLocations.readyToGo(id, untouchedFromFile(id));
        KvellAccessParts.removed(id, (String) current.get('Name'), ready);
        if (!ready) return false;
        // Last, so nothing after it can refuse: a location deleted and put back by a rollback is one Salesforce may then refuse
        // to save, even for someone it shows it to (docs/engineering/access-salesforce.md, "A location deleted and put back").
        removing = id;
        try {
            KvellLocations.remove(id);
        } finally {
            removing = null;
        }
        return true;
    }

    /**
     * In a center moved over, the one location this class is adding, or removing, at this moment: how the trigger
     * (KvellAccessDepartments) tells its save from anyone else's. Private, so only code here can set them, around that one
     * save each (create, removeLocation), and always cleared after it.
     */
    @TestVisible
    private static Boolean adding = false;
    @TestVisible
    private static Id removing;

    public static Boolean isAdding() {
        return adding;
    }

    public static Boolean isRemoving(Id location) {
        return removing != null && removing == location;
    }

    /** ACCESS-43: what says who may open a location is never set as a plain field, by anyone. */
    private static void notWhoOpens(String o, Schema.DescribeFieldResult f, String nothing) {
        if (o == 'Kvell_Center__c' && (f.getName() == 'OwnerId' || f.getName() == 'Only_People_Chosen__c')) {
            if (KvellAccessStore.movedOver()) throw new RefusalException(KvellAccess.IN_PEOPLE + ' ' + nothing);
            throw new RefusalException('Who can open this ' + word('location', 'location') + ' is changed in Setup. ' + nothing);
        }
    }

    // ---------- a person's details erased (HIST-25 to HIST-31, D282, D291) ----------

    private static final String NOT_FOR_ERASED = 'That is for a person whose details were erased, so nothing can be changed for them. Nothing was saved.';
    private static final String NOT_UNDONE_ERASED = 'That change belongs to a person whose details were erased, so it can\'t be undone. Nothing was undone.';
    private static final String NOT_UNDONE_ERASING = 'Erasing a person\'s details can\'t be undone. Nothing was undone.';
    /**
     * Where a step names a record (HIST-21), as the in-memory door reads it: its own id, a cover's or links step's records,
     * the lookups in its fields. A key is compared ignoring letter case (holdsKey): Salesforce takes a field's name in any
     * letter case ("teacher__c"), so the guard must as well.
     */
    private static final Set<String> NAMES_ONE = new Set<String>{
        'id', 'teacherid', 'roomid', 'programid', 'standsinfor', 'parent',
        'center__c', 'teacher__c', 'room__c', 'program__c', 'age_group__c', 'special_day__c', 'stands_in_for__c', 'request__c', 'replaces__c'
    };
    private static final Set<String> NAMES_MANY = new Set<String>{ 'wanted', 'standinblocks' };
    /** The kinds of record that are a teacher's (by Teacher__c; a cover also by Stands_In_For__c), and the teacher's own. */
    private static final Set<String> A_TEACHERS = new Set<String>{
        'Kvell_Teacher__c', 'Kvell_Usual_Block__c', 'Kvell_Absence__c', 'Kvell_Cover__c', 'Kvell_Request__c', 'Kvell_Message__c', 'Kvell_Day_Change__c', 'Kvell_Meeting__c'
    };
    /**
     * A person's details erased at the location the change names, by KvellErase, which checks who asks first (ACCESS-52). In a
     * center moved over, `elsewhere` in place of a location goes to KvellEraseElsewhere, which finds it from the person.
     */
    private static Map<String, Object> erase(Map<String, Object> change) {
        Datetime seen = parseSeen(change.get('seen'));
        forgetShared();
        KvellMove.holdForErasing(); // a move being made may have the person's name in its draft: that lock comes before even the next
        KvellAccessParts.hold(KvellErase.NOTHING); // moved over, names are taken out of access too: that lock comes before any other
        Boolean elsewhere = KvellAccessStore.movedOver() && change.get('elsewhere') == true;
        if (!elsewhere) arrive((String) change.get('location'), KvellErase.NOTHING);
        // HIST-31: rows someone else holds past Salesforce's wait, or a deadlock, anywhere in the erasure: in Kvell's words, nothing erased.
        try {
            Map<String, Object> erased = elsewhere ? KvellEraseElsewhere.erase(change, seen) : KvellErase.erase(here, change, seen, hereZone);
            if (Test.isRunningTest() && eraseBusyInTest) throw new DmlException('Update failed. First exception on row 0; first error: UNABLE_TO_LOCK_ROW, unable to obtain exclusive access to this record: []');
            return erased;
        } catch (DmlException e) {
            if (!isBusy(e)) throw e;
            throw new RefusalException(busyText(KvellErase.NOTHING));
        } catch (QueryException e) {
            if (!isBusy(e)) throw e;
            throw new RefusalException(busyText(KvellErase.NOTHING));
        }
    }

    @TestVisible
    private static Boolean eraseBusyInTest = false; // lets a test meet a row another change holds, met once the erasure has written

    /**
     * DATA-67, HIST-29: which of `teacherIds` are erased, read after their rows are locked (FOR UPDATE, which takes no
     * ORDER BY). KvellErase locks the person's row before it checks anything, so a change for a teacher waits for an
     * erasure under way and then sees them erased, or is done first and the erasure then finds what it planned.
     */
    private static Set<Id> erasedLocked(Set<Id> teacherIds, String nothing) {
        Set<Id> gone = new Set<Id>();
        if (teacherIds.isEmpty()) return gone;
        List<Kvell_Teacher__c> held;
        try {
            if (Test.isRunningTest() && teachersBusyInTest) throw new QueryException('UNABLE_TO_LOCK_ROW: unable to obtain exclusive access to this record');
            held = [SELECT Id, Erased__c FROM Kvell_Teacher__c WHERE Id IN :teacherIds WITH USER_MODE FOR UPDATE];
        } catch (QueryException e) {
            if (!isBusy(e)) throw e;
            throw new RefusalException(busyText(nothing));
        }
        for (Kvell_Teacher__c t : held) {
            if (t.Erased__c) gone.add(t.Id);
        }
        return gone;
    }

    @TestVisible
    private static Boolean teachersBusyInTest = false; // lets a test meet a teacher another change holds (Apex runs one transaction at a time)

    /**
     * Whether a locking read, or a save, met rows someone else still holds once Salesforce stops waiting, or a deadlock
     * (as KvellIdNumbers, T23).
     */
    public static Boolean isBusy(Exception e) {
        String message = e.getMessage();
        return message != null && (message.contains('Record Currently Unavailable') || message.contains('UNABLE_TO_LOCK_ROW') || message.contains('DEADLOCK') || message.contains('deadlock'));
    }

    /** A change that met a teacher someone else is changing at that moment, in Kvell's words, then what wasn't done (`nothing`). */
    public static String busyText(String nothing) {
        return 'Someone is changing that ' + word('teacher', 'teacher') + ' right now. Please try again in a moment. ' + nothing;
    }

    /** The ids of a teacher's records (or a teacher) that `value` names where a record is named (NAMES_ONE, NAMES_MANY). */
    private static void namedIn(Object value, String key, Set<Id> ids) {
        if (value instanceof String) {
            if (key == null || !holdsKey(NAMES_ONE, key)) return;
            Id id = KvellLocations.idOf(value);
            if (id != null && A_TEACHERS.contains(String.valueOf(id.getSObjectType()))) ids.add(id);
        } else if (value instanceof List<Object>) {
            for (Object v : (List<Object>) value) namedIn(v, key != null && holdsKey(NAMES_MANY, key) ? 'id' : null, ids);
        } else if (value instanceof Map<String, Object>) {
            Map<String, Object> m = (Map<String, Object>) value;
            for (String k : m.keySet()) namedIn(m.get(k), k, ids);
        }
    }

    /** Whether `key` is one of `names`, letter case ignored (equalsIgnoreCase, the same in every user's locale). */
    private static Boolean holdsKey(Set<String> names, String key) {
        for (String n : names) if (n.equalsIgnoreCase(key)) return true;
        return false;
    }

    /** The teachers `ids` are or belong to: a teacher itself, and the teacher of each record of a teacher's (a cover's stand-in too). */
    private static Set<Id> teachersOf(Set<Id> ids) {
        Set<Id> teachers = new Set<Id>();
        Map<String, Set<Id>> byKind = new Map<String, Set<Id>>();
        for (Id id : ids) {
            String o = String.valueOf(id.getSObjectType());
            if (o == 'Kvell_Teacher__c') teachers.add(id);
            if (o == 'Kvell_Teacher__c' || !A_TEACHERS.contains(o)) continue;
            if (!byKind.containsKey(o)) byKind.put(o, new Set<Id>());
            byKind.get(o).add(id);
        }
        for (String o : byKind.keySet()) {
            Boolean cover = o == 'Kvell_Cover__c';
            for (SObject r : Database.queryWithBinds(
                'SELECT Teacher__c' + (cover ? ', Stands_In_For__c' : '') + ' FROM ' + o + ' WHERE Id IN :ids',
                new Map<String, Object>{ 'ids' => byKind.get(o) }, AccessLevel.USER_MODE
            )) {
                if (r.get('Teacher__c') != null) teachers.add((Id) r.get('Teacher__c'));
                if (cover && r.get('Stands_In_For__c') != null) teachers.add((Id) r.get('Stands_In_For__c'));
            }
        }
        return teachers;
    }

    /**
     * DATA-67, HIST-29: a change that names a person erased, or a record of theirs, is refused whole. The teachers it
     * names are locked first and only then read for being erased (erasedLocked), so it can't land beside an erasure.
     */
    private static void forNobodyErased(List<Object> steps) {
        Set<Id> named = new Set<Id>();
        namedIn(steps, null, named);
        if (named.isEmpty()) return;
        Set<Id> gone = erasedLocked(teachersOf(named), 'Nothing was saved.');
        if (gone.isEmpty()) return;
        // HIST-35: a cover of theirs named alongside its program's day taken off gets that day's words.
        Kvell_Program_Day__c taken = dayTakenOffWith(named, gone, steps);
        throw new RefusalException(taken != null ? pastCoversErased(taken.Program__c, repeatsOn(taken)) : NOT_FOR_ERASED);
    }

    /**
     * HIST-35 (memoryDoor's dayTakenOffWith): the placed day, as it is before the change, that a step of `steps` removes or
     * changes, when it is a day of the program of a cover `named` that is an erased person's (`gone`), or stands in for one,
     * and runs on the cover's date; else null. memoryDoor answers for the first record named that is theirs; here any such cover named gives these words.
     */
    private static Kvell_Program_Day__c dayTakenOffWith(Set<Id> named, Set<Id> gone, List<Object> steps) {
        Set<Id> coverIds = new Set<Id>();
        for (Id id : named) {
            if (id.getSObjectType() == Kvell_Cover__c.SObjectType) coverIds.add(id);
        }
        List<Id> dayIds = new List<Id>(); // in the order of the steps, as memoryDoor and the Rust keeper choose the day
        for (Object raw : steps) {
            if (!(raw instanceof Map<String, Object>)) continue;
            Map<String, Object> step = (Map<String, Object>) raw;
            if ((step.get('op') == 'delete' || step.get('op') == 'update') && step.get('o') == 'Kvell_Program_Day__c') {
                Id id = KvellLocations.idOf(step.get('id'));
                if (id != null) dayIds.add(id);
            }
        }
        if (coverIds.isEmpty() || dayIds.isEmpty()) return null;
        Map<Id, Kvell_Program_Day__c> found = new Map<Id, Kvell_Program_Day__c>([
            SELECT Id, Program__c, Date__c, Repeat_Until__c, Skipped_Dates__c FROM Kvell_Program_Day__c WHERE Id IN :dayIds WITH USER_MODE
        ]);
        for (Kvell_Cover__c c : [SELECT Id, Teacher__c, Stands_In_For__c, Program__c, Date__c FROM Kvell_Cover__c WHERE Id IN :coverIds WITH USER_MODE]) {
            if (c.Program__c == null || !(gone.contains(c.Teacher__c) || gone.contains(c.Stands_In_For__c))) continue;
            for (Id dayId : dayIds) {
                Kvell_Program_Day__c d = found.get(dayId);
                if (d != null && d.Program__c == c.Program__c && runsOn(d, c.Date__c)) return d;
            }
        }
        return null;
    }

    /** Whether a placed day repeats: it has a last date after its first (one before it runs once). */
    private static Boolean repeatsOn(SObject d) {
        return d.get('Repeat_Until__c') != null && d.get('Date__c') != null && (Date) d.get('Repeat_Until__c') > (Date) d.get('Date__c');
    }

    /**
     * HIST-35: why a program's days can't be taken off when that would take off a cover of an erased person's, or one standing
     * in for them. "End its repeat instead." is said only when the placed day taken off (as it was before the change) repeats.
     */
    private static String pastCoversErased(Id programId, Boolean repeats) {
        List<Kvell_Program__c> found = [SELECT Name FROM Kvell_Program__c WHERE Id = :programId WITH USER_MODE];
        String name = found.isEmpty() || String.isBlank(found[0].Name) ? '(no name)' : found[0].Name.trim();
        return name + ' has past ' + word('cover', 'cover') + 's by a person whose details were erased, so those days can\'t be taken off.' + (repeats ? ' End its repeat instead.' : '') + ' Nothing was saved.';
    }

    /**
     * HIST-35: whether a cover is an erased person's, or stands in for one, by the teachers locked and read for being erased
     * (`erased` of `locked`, from erasedLocked). A cover naming a teacher that was not locked (it changed hands between the
     * unlocked read and the locking one) is refused as busy, nothing saved: the erasure may be running for them.
     */
    private static Boolean coverOfErased(SObject c, Set<Id> locked, Set<Id> erased) {
        Boolean theirs = false;
        for (String field : new List<String>{ 'Teacher__c', 'Stands_In_For__c' }) {
            Id teacher = (Id) c.get(field);
            if (teacher == null) continue;
            if (!locked.contains(teacher)) throw new RefusalException(busyText('Nothing was saved.'));
            theirs = theirs || erased.contains(teacher);
        }
        return theirs;
    }

    /** HIST-28: an Undo of a change that names a person erased anywhere in it, or a record of theirs; locked as forNobodyErased. */
    private static void undoneForNobodyErased(List<Object> records) {
        Set<Id> teachers = new Set<Id>();
        Set<Id> theirs = new Set<Id>();
        for (Object item : records) {
            teacherIdsIn(item, teachers);
            Id id = item instanceof Map<String, Object> ? KvellLocations.idOf(((Map<String, Object>) item).get('id')) : null;
            if (id != null) theirs.add(id);
        }
        teachers.addAll(teachersOf(theirs));
        if (!erasedLocked(teachers, 'Nothing was undone.').isEmpty()) throw new RefusalException(NOT_UNDONE_ERASED);
    }

    /** Every teacher's id written as text anywhere in `value`. */
    private static void teacherIdsIn(Object value, Set<Id> ids) {
        if (value instanceof String) {
            String text = (String) value;
            if ((text.length() == 15 || text.length() == 18) && text.startsWith(TEACHER_PREFIX)) {
                Id id = KvellLocations.idOf(text);
                if (id != null && id.getSObjectType() == Kvell_Teacher__c.SObjectType) ids.add(id);
            }
        } else if (value instanceof List<Object>) {
            for (Object v : (List<Object>) value) teacherIdsIn(v, ids);
        } else if (value instanceof Map<String, Object>) {
            for (Object v : ((Map<String, Object>) value).values()) teacherIdsIn(v, ids);
        }
    }

    private static final String TEACHER_PREFIX = Kvell_Teacher__c.SObjectType.getDescribe().getKeyPrefix();

    /** DATA-67: that a person is erased is set only by erasing them (KvellErase), or by a Kvell file that says so; never as a plain field. */
    private static void notErasedByHand(String o, Schema.DescribeFieldResult f, String nothing) {
        if (o == 'Kvell_Teacher__c' && f.getName().equalsIgnoreCase('Erased__c')) throw new RefusalException('That can\'t be set here. ' + nothing);
    }

    /**
     * HIST-21: every record `named` touches or points at (steps from a screen, or history records:
     * any Id anywhere in them) must belong to this location, or the whole change is refused. Every
     * change passes through here twice, before its steps run and with what they touched, and so does
     * Undo: the one place this is checked. One at a location the admin can't open, or nowhere at all,
     * is refused in the same words, so nothing is given away; one removed since is left to its step's own.
     */
    private static void stay(Object named, String nothing) {
        Set<Id> ids = new Set<Id>();
        gather(named, ids);
        ids.removeAll(atHome);
        Map<Id, Id> found = KvellLocations.of(ids);
        for (Id id : ids) {
            if (here == null || found.get(id) != here) throw new RefusalException('That belongs to another ' + word('location', 'location') + '. ' + nothing);
        }
        atHome.addAll(found.keySet());
    }

    private static void gather(Object value, Set<Id> ids) {
        if (value instanceof List<Object>) {
            for (Object v : (List<Object>) value) gather(v, ids);
        } else if (value instanceof List<Map<String, Object>>) {
            for (Map<String, Object> v : (List<Map<String, Object>>) value) gather(v, ids);
        } else if (value instanceof Map<String, Object>) {
            for (Object v : ((Map<String, Object>) value).values()) gather(v, ids);
        } else if (value instanceof String || value instanceof Id) {
            Id id = KvellLocations.idOf(value);
            if (id != null) ids.add(id);
        }
    }

    public static Datetime parseSeen(Object value) {
        if (value == null || String.isBlank(String.valueOf(value))) {
            throw new RefusalException('That didn\'t go through. Please reload the page and try again.');
        }
        try {
            Datetime at = (Datetime) JSON.deserialize('"' + String.valueOf(value) + '"', Datetime.class);
            return Datetime.newInstanceGmt(at.dateGmt(), Time.newInstance(at.hourGmt(), at.minuteGmt(), at.secondGmt(), 0));
        } catch (Exception e) {
            throw new RefusalException('That didn\'t go through. Please reload the page and try again.');
        }
    }

    /**
     * A cover chosen in Assign cover, the only way a cover is made (HIST-19): its plain refusals
     * (ACT-7), then a fresh look at what changed since the admin's records were read: another cover
     * for this teacher or in this room (or special program, HIST-16) then, the teacher's usual
     * schedule or an absence, or the room or program itself (D93, HIST). A cover names a room or a
     * special program (ACT-67).
     */
    private static Map<String, Object> cover(Map<String, Object> step, Datetime seen, Map<String, Id> made) {
        String serviceDate = step.get('date') instanceof String ? (String) step.get('date') : null;
        Kvell_Cover__c c = coverFor(
            (Id) step.get('teacherId'), (Id) step.get('roomId'), (Id) step.get('programId'),
            isDateText(serviceDate) ? Date.valueOf(serviceDate) : null,
            (String) step.get('start'), (String) step.get('end')
        );
        Kvell_Teacher__c teacher = lockedTeacher(c.Teacher__c);
        // ACT-76, ACT-78 (D163): a stand-in names the absent teacher whose place they take: not themselves,
        // still absent the whole day, their day as the screen read it (checked once for the change).
        if (step.get('standsInFor') != null) {
            Id standsInFor = KvellLocations.idOf(step.get('standsInFor'));
            if (standsInFor == null || standsInFor.getSObjectType() != Kvell_Teacher__c.SObjectType) throw new RefusalException(teacherGone());
            if (standsInFor == c.Teacher__c) throw new RefusalException('Choose someone other than ' + teacher.Name + ' to put in their place.');
            standInStillAbsent(standsInFor, c.Date__c, seen, step.get('standInBlocks'));
            standInFree(c, standsInFor, teacher.Name, false);
            c.Stands_In_For__c = standsInFor;
        }
        SObject place = lockedPlace(c.Program__c != null ? c.Program__c : c.Room__c);
        String placeName = (String) place.get('Name');
        if (savedSince(place, seen)) throw new ChangedSinceException(changedText(place, placeName, 'Nothing was saved.'));
        String spokenTimes = spoken(c.Start_Time__c, c.End_Time__c);
        Id roomId = c.Room__c;
        Id programId = c.Program__c;
        if (programId != null && checkedOnce.add('days:' + programId)) programDaysUnchanged(programId, placeName, seen);
        for (Kvell_Cover__c other : [
            SELECT Id, Teacher__c, Teacher__r.Name, Room__c, Room__r.Name, Program__c, Program__r.Name, Start_Time__c, End_Time__c,
                LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
            FROM Kvell_Cover__c
            WHERE Date__c = :c.Date__c AND Start_Time__c < :c.End_Time__c AND End_Time__c > :c.Start_Time__c
                AND (Teacher__c = :c.Teacher__c OR (Room__c != null AND Room__c = :roomId) OR (Program__c != null AND Program__c = :programId))
            WITH USER_MODE
        ]) {
            if (!savedSince(other, seen)) continue;
            String otherPlace = other.Program__c != null ? other.Program__r.Name : other.Room__r.Name;
            if (other.Teacher__c == c.Teacher__c) {
                throw new ChangedSinceException(teacher.Name + ' is already ' + word('covering', 'covering') + ' ' + otherPlace + ', '
                    + spoken(other.Start_Time__c, other.End_Time__c) + '. ' + who(other) + ' added it '
                    + when(other.LastModifiedDate) + '. Nothing was saved.');
            }
            throw new ChangedSinceException(other.Teacher__r.Name + ' is now in ' + placeName + ', '
                + spoken(other.Start_Time__c, other.End_Time__c) + '. ' + who(other) + ' added it ' + when(other.LastModifiedDate) + '. Nothing was saved.');
        }
        // R36, R37: a block on that weekday or on chosen dates that repeats onto the date; availability places nobody.
        for (Kvell_Usual_Block__c b : blocksOn(c.Teacher__c, c.Date__c)) {
            if (b.Kind__c == 'Available' || b.Start_Time__c >= c.End_Time__c || b.End_Time__c <= c.Start_Time__c) continue;
            if (!savedSince(b, seen) || !repeatsOnto(b, c.Date__c)) continue;
            String at = b.Kind__c == 'Room' && b.Room__r != null ? 'in ' + b.Room__r.Name : 'on ' + (b.Kind__c == 'Break' ? word('break', 'break') : b.Kind__c == 'Planning' ? word('planning', 'planning time') : 'shift');
            throw new ChangedSinceException(who(b) + ' changed ' + teacher.Name + '\'s ' + word('usualSchedule', 'usual schedule') + ' ' + when(b.LastModifiedDate)
                + '. ' + teacher.Name + ' is now ' + at + ' at that time. Nothing was saved.');
        }
        // An absence with only one of its times (R39) is never saved here (Times_Both_Or_Neither), so none
        // saved since the screen read can be one; the door on one computer or in the cloud says it as a change.
        for (Kvell_Absence__c a : absencesOn(c.Teacher__c, c.Date__c)) {
            Boolean overlaps = a.Start_Time__c == null || (a.Start_Time__c < c.End_Time__c && a.End_Time__c > c.Start_Time__c);
            if (!overlaps || !savedSince(a, seen)) continue;
            // Never the reason (D25).
            throw new ChangedSinceException(teacher.Name + ' is now ' + word('absent', 'absent') + ' at that time. ' + who(a) + ' recorded it ' + when(a.LastModifiedDate)
                + '. Nothing was saved.');
        }
        insert as user c;
        made.put(step.get('ref') == null ? 'cover' : (String) step.get('ref'), c.Id);
        Map<String, Object> after = new Map<String, Object>{
            'Teacher__c' => c.Teacher__c, 'Date__c' => plain(c.Date__c),
            'Start_Time__c' => plain(c.Start_Time__c), 'End_Time__c' => plain(c.End_Time__c)
        };
        if (c.Program__c != null) after.put('Program__c', c.Program__c);
        else after.put('Room__c', c.Room__c);
        if (c.Stands_In_For__c != null) after.put('Stands_In_For__c', c.Stands_In_For__c);
        return entry('Kvell_Cover__c', c.Id, 'create', name(step, teacher.Name + ' in ' + placeName + ', ' + spokenTimes), null, after);
    }

    /**
     * ACT-79 (D163): a stand-in's covers come off together. A change removing some of one person's
     * covers in an absent teacher's place that day, but not all of them, is refused with how to take
     * them out on any date (Take out, in Coverage or their week), whoever sends it.
     */
    private static void standInsWhole(List<Object> steps) {
        Set<Id> going = new Set<Id>();
        for (Object raw : steps) {
            Map<String, Object> step = (Map<String, Object>) raw;
            if (step.get('op') != 'delete' || step.get('o') != 'Kvell_Cover__c') continue;
            Id id = KvellLocations.idOf(step.get('id'));
            if (id != null) going.add(id);
        }
        if (going.isEmpty()) return;
        Set<String> sets = new Set<String>();
        Set<Id> absent = new Set<Id>();
        Set<Date> days = new Set<Date>();
        for (Kvell_Cover__c c : [SELECT Teacher__c, Stands_In_For__c, Date__c FROM Kvell_Cover__c WHERE Id IN :going AND Stands_In_For__c != null WITH USER_MODE]) {
            sets.add(c.Teacher__c + ':' + c.Stands_In_For__c + ':' + c.Date__c);
            absent.add(c.Stands_In_For__c);
            days.add(c.Date__c);
        }
        if (sets.isEmpty()) return;
        for (Kvell_Cover__c rest : [
            SELECT Teacher__c, Teacher__r.Name, Stands_In_For__c, Stands_In_For__r.Name, Date__c FROM Kvell_Cover__c
            WHERE Stands_In_For__c IN :absent AND Date__c IN :days AND Id NOT IN :going WITH USER_MODE
        ]) {
            if (!sets.contains(rest.Teacher__c + ':' + rest.Stands_In_For__c + ':' + rest.Date__c)) continue;
            String dayWords = Datetime.newInstanceGmt(rest.Date__c, Time.newInstance(12, 0, 0, 0)).formatGmt('EEE, MMM d');
            throw new RefusalException(rest.Teacher__r.Name + ' is in ' + rest.Stands_In_For__r.Name + '\'s place on ' + dayWords
                + ', so their ' + word('cover', 'cover') + 's that day come off together. To take them out, choose "Take ' + rest.Teacher__r.Name
                + ' out of ' + rest.Stands_In_For__r.Name + '\'s place" in Coverage or in ' + rest.Teacher__r.Name + '\'s week. Nothing was saved.');
        }
    }

    // ---------- what a change's covers share, read once for the change (a stand-in's many pieces) ----------

    private static Map<Id, Kvell_Teacher__c> teachersLocked = new Map<Id, Kvell_Teacher__c>();
    private static Map<Id, SObject> placesLocked = new Map<Id, SObject>();
    private static Map<String, List<Kvell_Usual_Block__c>> blocksRead = new Map<String, List<Kvell_Usual_Block__c>>();
    private static Map<String, List<Kvell_Absence__c>> absencesRead = new Map<String, List<Kvell_Absence__c>>();
    private static Set<String> checkedOnce = new Set<String>();
    private static Map<String, List<Kvell_Cover__c>> standInsRead = new Map<String, List<Kvell_Cover__c>>();
    private static Map<String, Boolean> standInsLocked = new Map<String, Boolean>();

    private static void forgetShared() {
        standInsRead.clear();
        standInsLocked.clear();
        teachersLocked.clear();
        placesLocked.clear();
        blocksRead.clear();
        absencesRead.clear();
        checkedOnce.clear();
    }

    private static Kvell_Teacher__c lockedTeacher(Id teacherId) {
        if (!teachersLocked.containsKey(teacherId)) {
            teachersLocked.put(teacherId, [SELECT Id, Name FROM Kvell_Teacher__c WHERE Id = :teacherId WITH USER_MODE FOR UPDATE]);
        }
        return teachersLocked.get(teacherId);
    }

    private static SObject lockedPlace(Id placeId) {
        if (!placesLocked.containsKey(placeId)) {
            placesLocked.put(placeId, placeId.getSObjectType() == Kvell_Program__c.SObjectType
                ? (SObject) [
                    SELECT Id, Name, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
                    FROM Kvell_Program__c WHERE Id = :placeId WITH USER_MODE FOR UPDATE
                ]
                : (SObject) [
                    SELECT Id, Name, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
                    FROM Kvell_Room__c WHERE Id = :placeId WITH USER_MODE FOR UPDATE
                ]);
        }
        return placesLocked.get(placeId);
    }

    /** A teacher's usual blocks that may fall on the date: on its weekday or on chosen dates, within their effective dates. */
    private static List<Kvell_Usual_Block__c> blocksOn(Id teacherId, Date day) {
        String key = teacherId + ':' + day;
        if (!blocksRead.containsKey(key)) {
            String weekday = Datetime.newInstanceGmt(day, Time.newInstance(12, 0, 0, 0)).formatGmt('EEEE');
            blocksRead.put(key, [
                SELECT Id, Room__r.Name, Kind__c, Repeats__c, Dates__c, Weeks__c, Start_Time__c, End_Time__c,
                    Teacher__r.Center__r.Cycle_Weeks__c, Teacher__r.Center__r.Week_Marks__c, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
                FROM Kvell_Usual_Block__c
                WHERE Teacher__c = :teacherId AND (Weekday__c = :weekday OR Repeats__c = 'On Chosen Dates')
                    AND (Effective_From__c = null OR Effective_From__c <= :day) AND (Effective_Until__c = null OR Effective_Until__c >= :day)
                WITH USER_MODE
            ]);
        }
        return blocksRead.get(key);
    }

    private static List<Kvell_Absence__c> absencesOn(Id teacherId, Date day) {
        String key = teacherId + ':' + day;
        if (!absencesRead.containsKey(key)) {
            absencesRead.put(key, [
                SELECT Id, Start_Time__c, End_Time__c, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
                FROM Kvell_Absence__c WHERE Teacher__c = :teacherId AND Date__c = :day WITH USER_MODE
            ]);
        }
        return absencesRead.get(key);
    }

    /**
     * ACT-82 (D175): nobody is put in an absent teacher's place for a time someone already stands in for
     * them that day (two admins choosing at once, or an Undo putting someone back, ACT-81). The absent
     * teacher's whole-day absence that day is locked first, so two saves at the same moment, from any
     * room, wait for each other and the second reads the first's stand-in; then their stand-in covers
     * that day are read once for the change. With no whole-day absence there any more (ACT-78), refused.
     */
    private static void standInFree(Kvell_Cover__c c, Id absentId, String name, Boolean undoing) {
        String key = absentId + ':' + c.Date__c;
        String dayWords = Datetime.newInstanceGmt(c.Date__c, Time.newInstance(12, 0, 0, 0)).formatGmt('EEE, MMM d');
        if (!standInsLocked.containsKey(key)) {
            standInsLocked.put(key, ![
                SELECT Id FROM Kvell_Absence__c
                WHERE Teacher__c = :absentId AND Date__c = :c.Date__c AND Start_Time__c = null AND End_Time__c = null
                WITH USER_MODE FOR UPDATE
            ].isEmpty());
        }
        if (!standInsLocked.get(key)) {
            List<Kvell_Teacher__c> absent = [SELECT Name FROM Kvell_Teacher__c WHERE Id = :absentId WITH USER_MODE];
            String absentName = absent.isEmpty() ? 'That ' + word('teacher', 'teacher') : absent[0].Name;
            throw new RefusalException(absentName + ' isn\'t ' + word('absent', 'absent') + ' the whole day on ' + dayWords + ' any more, so '
                + (undoing ? teacherName(c.Teacher__c, name) + ' can\'t be put back in their place. Nothing was undone.' : 'nobody can be put in their place. Nothing was saved.'));
        }
        if (!standInsRead.containsKey(key)) {
            standInsRead.put(key, [
                SELECT Teacher__c, Teacher__r.Name, Stands_In_For__r.Name, Start_Time__c, End_Time__c FROM Kvell_Cover__c
                WHERE Stands_In_For__c = :absentId AND Date__c = :c.Date__c WITH USER_MODE
            ]);
        }
        for (Kvell_Cover__c other : standInsRead.get(key)) {
            if (other.Start_Time__c >= c.End_Time__c || other.End_Time__c <= c.Start_Time__c) continue;
            if (undoing && other.Teacher__c == c.Teacher__c) {
                throw new RefusalException(other.Teacher__r.Name + ' is already back in ' + other.Stands_In_For__r.Name + '\'s place on ' + dayWords + ', '
                    + spoken(other.Start_Time__c, other.End_Time__c) + '. Nothing was undone.');
            }
            if (undoing) {
                throw new RefusalException(other.Teacher__r.Name + ' is in ' + other.Stands_In_For__r.Name + '\'s place on ' + dayWords + ', '
                    + spoken(other.Start_Time__c, other.End_Time__c) + ' now, so ' + teacherName(c.Teacher__c, name) + ' can\'t be put back in for that time. Nothing was undone.');
            }
            throw new RefusalException(other.Teacher__r.Name + ' is already in ' + other.Stands_In_For__r.Name + '\'s place on ' + dayWords + ', '
                + spoken(other.Start_Time__c, other.End_Time__c) + ', so nobody else can be put in for that time. Nothing was saved.');
        }
    }

    /**
     * ACT-78 (D163): the teacher a stand-in takes the place of is still absent the whole day, and
     * neither their absences that day nor their usual schedule for it changed since the screen read
     * them (the pieces it sent are that day): none of the blocks the screen worked the day out from
     * (`blocksUsed`, their ids) is gone, and none there was saved since. Checked once for the change,
     * however many pieces.
     */
    private static void standInStillAbsent(Id absentId, Date day, Datetime seen, Object blocksUsed) {
        if (!checkedOnce.add('standIn:' + absentId + ':' + day)) return;
        List<Kvell_Teacher__c> found = [SELECT Id, Name FROM Kvell_Teacher__c WHERE Id = :absentId WITH USER_MODE];
        if (found.isEmpty()) throw new RefusalException(teacherGone());
        String absentName = found[0].Name;
        String dayWords = Datetime.newInstanceGmt(day, Time.newInstance(12, 0, 0, 0)).formatGmt('EEE, MMM d');
        Boolean allDay = false;
        for (Kvell_Absence__c a : absencesOn(absentId, day)) {
            if (savedSince(a, seen)) {
                throw new ChangedSinceException(who(a) + ' changed when ' + absentName + ' is ' + word('absent', 'absent') + ' on ' + dayWords + ' '
                    + when(a.LastModifiedDate) + ' since you opened it. Nobody was put in their place. Nothing was saved.');
            }
            if (a.Start_Time__c == null && a.End_Time__c == null) allDay = true;
        }
        if (!allDay) {
            throw new RefusalException(absentName + ' isn\'t ' + word('absent', 'absent') + ' the whole day on ' + dayWords
                + ' any more, so nobody can be put in their place. Nothing was saved.');
        }
        // A block the screen worked their day out from that is no longer there for that day (removed since).
        Set<String> held = new Set<String>();
        for (Kvell_Usual_Block__c b : blocksOn(absentId, day)) {
            if (repeatsOnto(b, day)) held.add(String.valueOf(b.Id));
        }
        if (blocksUsed instanceof List<Object>) {
            for (Object used : (List<Object>) blocksUsed) {
                Id usedId = KvellLocations.idOf(used);
                if (usedId == null || !held.contains(String.valueOf(usedId))) {
                    throw new ChangedSinceException('Part of ' + absentName + '\'s ' + word('usualSchedule', 'usual schedule') + ' for ' + dayWords
                        + ' was removed or moved since you opened it. Nobody was put in their place. Nothing was saved.');
                }
            }
        }
        for (Kvell_Usual_Block__c b : blocksOn(absentId, day)) {
            if (!savedSince(b, seen) || !repeatsOnto(b, day)) continue;
            throw new ChangedSinceException(who(b) + ' changed ' + absentName + '\'s ' + word('usualSchedule', 'usual schedule') + ' '
                + when(b.LastModifiedDate) + ' since you opened it. Nobody was put in their place. Nothing was saved.');
        }
    }

    /**
     * R36 (D154, D163), as the coverage rules' blockAppliesOn: whether a usual block found on the date's
     * weekday, or on chosen dates, within its effective dates, repeats onto the date: every week, or on its
     * chosen dates only. A repeat it doesn't know (every 2, 3 or 4 weeks included, which Kvell no longer
     * does, D163), chosen dates with none, or with one that isn't a date, never applies.
     */
    @TestVisible
    private static Boolean repeatsOnto(Kvell_Usual_Block__c b, Date day) {
        Kvell_Center__c center = b.Teacher__r == null ? null : b.Teacher__r.Center__r;
        return repeatsOnto(b, day, center == null ? null : center.Cycle_Weeks__c, center == null ? null : center.Week_Marks__c);
    }

    /**
     * R45 (D197), as the coverage rules read a center's cycle: a weekly block in certain weeks (its Weeks__c,
     * such as 1,3) applies only in those weeks of the cycle; with a week the cycle doesn't have, never. The
     * cycle is 1 (every week) unless Cycle_Weeks__c is 2 to 8.
     */
    @TestVisible
    private static Boolean repeatsOnto(Kvell_Usual_Block__c b, Date day, Decimal cycleWeeks, String weekMarks) {
        String repeat = b.Repeats__c == null ? 'Every Week' : b.Repeats__c;
        Integer weeks = cycleWeeks == null || cycleWeeks != cycleWeeks.intValue() || cycleWeeks < 1 || cycleWeeks > 8 ? 1 : cycleWeeks.intValue();
        if (repeat == 'Every Week' && weeks > 1 && String.isNotBlank(b.Weeks__c)) {
            Set<Integer> mine = new Set<Integer>();
            for (String w : b.Weeks__c.replaceAll('[\\p{Z}\\uFEFF]', ' ').trim().split('[\\s,;]+')) {
                if (String.isBlank(w)) continue;
                if (!w.isNumeric() || Integer.valueOf(w) < 1 || Integer.valueOf(w) > weeks) return false;
                mine.add(Integer.valueOf(w));
            }
            if (!mine.isEmpty() && !mine.contains(weekOfCycle(weeks, weekMarks, day))) return false;
        }
        if (repeat == 'On Chosen Dates') {
            // Split as every part splits (commas, semicolons, spaces, line breaks), as JavaScript's \s does:
            // non-breaking and other Unicode spaces (and a byte-order mark) become plain spaces first, since
            // Apex's \s is ASCII only. One entry that isn't a date means the block never applies, as the
            // rules flag it (R36, notADate).
            String text = b.Dates__c == null ? '' : b.Dates__c.replaceAll('[\\p{Z}\\uFEFF]', ' ');
            Boolean onIt = false;
            for (String d : text.trim().split('[\\s,;]+')) {
                if (String.isBlank(d)) continue;
                if (!isDateText(d)) return false;
                if (d == String.valueOf(day)) onIt = true;
            }
            return onIt;
        }
        return repeat == 'Every Week';
    }

    /**
     * R45: a date's week in a cycle of `weeks` weeks: counted on from the last week numbered on or before
     * its week (Week_Marks__c, such as 2026-12-14:2,2027-01-04:1), or back from the first one after it;
     * with none, the week of Monday, January 1, 2024 is week 1.
     */
    @TestVisible
    private static Integer weekOfCycle(Integer weeks, String weekMarks, Date day) {
        Date monday = mondayOf(day);
        Date markMonday = FIRST_MONDAY;
        Integer markWeek = 1;
        Date firstMonday = null;
        Integer firstWeek = null;
        Date bestMonday = null;
        Integer bestWeek = null;
        String text = weekMarks == null ? '' : weekMarks.replaceAll('[\\p{Z}\\uFEFF]', ' ');
        for (String m : text.trim().split('[\\s,;]+')) {
            List<String> parts = m.split(':');
            if (parts.size() != 2 || !isDateText(parts[0]) || !parts[1].isNumeric()) continue;
            Integer w = Integer.valueOf(parts[1]);
            if (w < 1 || w > weeks) continue;
            Date dMonday = mondayOf(Date.valueOf(parts[0]));
            if (firstMonday == null || dMonday < firstMonday || (dMonday == firstMonday && w < firstWeek)) {
                firstMonday = dMonday;
                firstWeek = w;
            }
            if (dMonday <= monday && (bestMonday == null || dMonday > bestMonday || (dMonday == bestMonday && w > bestWeek))) {
                bestMonday = dMonday;
                bestWeek = w;
            }
        }
        if (bestMonday != null) {
            markMonday = bestMonday;
            markWeek = bestWeek;
        } else if (firstMonday != null) {
            markMonday = firstMonday;
            markWeek = firstWeek;
        }
        Integer n = markMonday.daysBetween(monday) / 7;
        return Math.mod(Math.mod(markWeek - 1 + n, weeks) + weeks, weeks) + 1;
    }

    // R45: a Monday, from which every Monday is a whole number of weeks.
    private static final Date FIRST_MONDAY = Date.newInstance(2024, 1, 1);

    /** The Monday of a date's week, whatever the user's locale. */
    private static Date mondayOf(Date d) {
        Integer off = Math.mod(FIRST_MONDAY.daysBetween(d), 7);
        return d.addDays(off < 0 ? -(off + 7) : -off);
    }

    /** A date written as Kvell writes it, yyyy-mm-dd, that is a real date (not February 30). */
    @TestVisible
    private static Boolean isDateText(String d) {
        if (d == null || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}', d)) return false;
        try {
            return String.valueOf(Date.valueOf(d)) == d;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * A cover checked (ACT-7), not yet saved: a teacher, exactly one room or special program
     * (ACCESS-38), a date and times, each refused in a plain sentence when missing, not a time, or no
     * longer in Kvell.
     */
    private static Kvell_Cover__c coverFor(Id teacherId, Id roomId, Id programId, Date coverDate, String startTime, String endTime) {
        if (teacherId == null) throw new RefusalException('Choose ' + aWord('teacher', 'teacher') + '.');
        if (roomId != null && programId != null) throw new RefusalException('Choose ' + aWord('room', 'room') + ' or ' + aWord('program', 'special program') + ', not both.');
        if (roomId == null && programId == null) throw new RefusalException('Choose ' + aWord('room', 'room') + '.');
        if (coverDate == null) throw new RefusalException('Choose a date.');
        if (String.isBlank(startTime)) throw new RefusalException('Choose a start time.');
        if (String.isBlank(endTime)) throw new RefusalException('Choose an end time.');
        Time startAt = wallClock(startTime);
        Time endAt = wallClock(endTime);
        if (!Schema.SObjectType.Kvell_Cover__c.isCreateable()
            || !Schema.SObjectType.Kvell_Teacher__c.isAccessible()
            || !Schema.SObjectType.Kvell_Room__c.isAccessible()) {
            throw new RefusalException(KvellAnswers.NO_ACCESS);
        }
        if (!teachersLocked.containsKey(teacherId) && [SELECT Id FROM Kvell_Teacher__c WHERE Id = :teacherId WITH USER_MODE].isEmpty()) {
            throw new RefusalException(teacherGone());
        }
        if (programId != null) {
            if (!placesLocked.containsKey(programId) && [SELECT Id FROM Kvell_Program__c WHERE Id = :programId WITH USER_MODE].isEmpty()) {
                throw new RefusalException('That ' + word('program', 'special program') + ' is no longer available.');
            }
            return new Kvell_Cover__c(
                Teacher__c = teacherId, Program__c = programId, Date__c = coverDate, Start_Time__c = startAt, End_Time__c = endAt
            );
        }
        if (!placesLocked.containsKey(roomId) && [SELECT Id FROM Kvell_Room__c WHERE Id = :roomId WITH USER_MODE].isEmpty()) {
            throw new RefusalException('That ' + word('room', 'room') + ' is no longer available.');
        }
        return new Kvell_Cover__c(
            Teacher__c = teacherId, Room__c = roomId, Date__c = coverDate, Start_Time__c = startAt, End_Time__c = endAt
        );
    }

    /**
     * HIST-19: a cover is made only by a cover step, with its checks, and never changed in place: a
     * plain record step making or changing one is refused, with nothing saved.
     */
    private static void notACover(String o) {
        if (o == 'Kvell_Cover__c') {
            throw new RefusalException('To change a ' + word('cover', 'cover') + ', remove it and assign a new one. Nothing was saved.');
        }
    }

    /**
     * HIST-16: a cover for a special program is refused when any day the program is placed on was
     * placed, changed or removed after the admin's records were read (D93), as the program itself is:
     * the cover's date may no longer be one it runs on. A day saved since is seen by when it was saved;
     * a day placed, changed or removed through the door also by its history entry (a removed day can't
     * be read any more). Only Setup's entries hold program days.
     */
    private static void programDaysUnchanged(Id programId, String programName, Datetime seen) {
        Set<String> dayIds = new Set<String>();
        for (Kvell_Program_Day__c d : [
            SELECT Id, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
            FROM Kvell_Program_Day__c WHERE Program__c = :programId WITH USER_MODE
        ]) {
            if (savedSince(d, seen)) throw new ChangedSinceException(daysChangedText(who(d), programName, d.LastModifiedDate));
            dayIds.add(String.valueOf(d.Id));
        }
        String program = String.valueOf(programId);
        Id me = UserInfo.getUserId();
        for (Kvell_Change__c e : [
            SELECT Records__c, CreatedDate, CreatedById, CreatedBy.FirstName, CreatedBy.Name
            FROM Kvell_Change__c WHERE Center__c = :here AND (CreatedDate > :seen OR (CreatedDate = :seen AND CreatedById != :me)) AND Area__c = 'Setup' WITH USER_MODE ORDER BY CreatedDate LIMIT 200
        ]) {
            for (Object raw : (List<Object>) JSON.deserializeUntyped(String.isBlank(e.Records__c) ? '[]' : e.Records__c)) {
                Map<String, Object> r = (Map<String, Object>) raw;
                if ((String) r.get('o') != 'Kvell_Program_Day__c') continue;
                Map<String, Object> before = r.get('before') instanceof Map<String, Object> ? (Map<String, Object>) r.get('before') : new Map<String, Object>();
                Map<String, Object> after = r.get('after') instanceof Map<String, Object> ? (Map<String, Object>) r.get('after') : new Map<String, Object>();
                Boolean ours = dayIds.contains(String.valueOf(r.get('id')))
                    || String.valueOf(before.get('Program__c')) == program || String.valueOf(after.get('Program__c')) == program;
                if (!ours) continue;
                String who = e.CreatedById == UserInfo.getUserId() ? 'You'
                    : e.CreatedBy == null ? 'Someone' : String.isBlank(e.CreatedBy.FirstName) ? e.CreatedBy.Name : e.CreatedBy.FirstName;
                throw new ChangedSinceException(daysChangedText(who, programName, e.CreatedDate));
            }
        }
    }

    private static String daysChangedText(String who, String programName, Datetime at) {
        return who + ' changed the days ' + programName + ' is placed on ' + when(at) + ' since you opened it. Nothing was saved.';
    }

    /** A new record. A field's value "@ref" is the id of a record an earlier step made. */
    private static Map<String, Object> create(Map<String, Object> step, Map<String, Id> made) {
        String o = objectOf(step);
        notACover(o);
        if (o == 'Kvell_Center__c' && here != null) throw new RefusalException('A new ' + word('location', 'location') + ' is added on its own. Nothing was saved.');
        Map<String, Schema.SObjectField> fieldMap = fieldsOf(o);
        SObject record = Schema.getGlobalDescribe().get(o).newSObject();
        Map<String, Object> after = new Map<String, Object>();
        Map<String, Object> given = step.get('fields') instanceof Map<String, Object> ? (Map<String, Object>) step.get('fields') : new Map<String, Object>();
        for (String field : given.keySet()) {
            if (field == 'Id') continue;
            Object value = resolve(given.get(field), made);
            Schema.DescribeFieldResult f = describe(fieldMap, o, field);
            notWhoOpens(o, f, 'Nothing was saved.');
            notErasedByHand(o, f, 'Nothing was saved.');
            record.put(field, typed(f, value));
            after.put(f.getName(), plain(record.get(field))); // Salesforce's own spelling, however it was sent (HIST-27)
        }
        if (KvellLocations.ownsField(o)) {
            record.put('Center__c', here);
            after.put('Center__c', here);
        }
        if (o == 'Kvell_Teacher__c') numbered(record, after);
        if (o == 'Kvell_Center__c') fileLast(step);
        adding = o == 'Kvell_Center__c';
        try {
            insert as user record;
        } finally {
            adding = false;
        }
        if (o == 'Kvell_Center__c') {
            here = record.Id;
            KvellAnswers.at(here);
            KvellAccessParts.added(here); // before anything is read or saved there, as the person: until then it isn't open to them
        }
        if (step.get('ref') != null) made.put((String) step.get('ref'), record.Id);
        return entry(o, record.Id, 'create', name(step, o), null, after);
    }

    // ---------- ID numbers (DATA-63 to DATA-66, FILE-21) ----------

    /** DATA-72: said without why, since another of their jobs may be where whoever asks can't look. */
    private static final String NUMBER_STAYS = 'This ID number can\'t be changed here. ';
    private static final String NO_MORE = 'Kvell can\'t make another ID number. Type one instead. Nothing was saved.';

    /** DATA-64: whether a step makes, types or numbers a teacher's number, or brings a file's last one in. */
    private static Boolean touchesNumbers(List<Object> steps) {
        for (Object raw : steps) {
            if (!(raw instanceof Map<String, Object>)) continue;
            Map<String, Object> step = (Map<String, Object>) raw;
            Object op = step.get('op');
            Object o = step.get('o');
            if ((op == 'create' || op == 'fill') && o == 'Kvell_Teacher__c') return true;
            if (op == 'create' && o == 'Kvell_Center__c' && step.containsKey('idLast')) return true;
            if (op == 'update' && o == 'Kvell_Teacher__c' && step.get('fields') instanceof Map<String, Object> && ((Map<String, Object>) step.get('fields')).containsKey('Employee_Number__c')) return true;
        }
        return false;
    }

    private static String numberingBusy() {
        return 'Someone is adding or numbering ' + word('teachers', 'teachers') + ' right now, so nothing was saved. Please try again in a moment.';
    }

    /** The series' record locked and the numbers read; when Salesforce stops waiting for it, said in plain words. */
    private static void numbersLocked() {
        try {
            KvellIdNumbers.load();
        } catch (KvellIdNumbers.BusyException e) {
            throw new RefusalException(numberingBusy());
        }
    }

    /** DATA-66: teachers with no number are numbered (the series' record locked first, only when there are some). */
    private static void numberLegacy() {
        try {
            KvellIdNumbers.numberLegacy();
        } catch (KvellIdNumbers.BusyException e) {
            throw new RefusalException(numberingBusy());
        }
    }

    /** DATA-64: the next number, or the words that there is no room for another. */
    private static String madeNumber(Set<String> reserved) {
        String idNumber = KvellIdNumbers.make(reserved);
        if (idNumber == null) throw new RefusalException(NO_MORE);
        return idNumber;
    }

    /** FILE-21: a file's last number (a step's `idLast`) raises the center's last; one that isn't a whole number of at most 15 digits refuses the change. */
    private static void fileLast(Map<String, Object> step) {
        if (!step.containsKey('idLast')) return;
        Object v = step.get('idLast');
        if (!(v instanceof Integer || v instanceof Long || v instanceof Decimal || v instanceof Double)) throw new RefusalException('That change couldn\'t be made. Nothing was saved.');
        Decimal n = Decimal.valueOf(String.valueOf(v));
        if (n < 0 || n > KvellIdNumbers.MOST || n != n.setScale(0)) throw new RefusalException('That change couldn\'t be made. Nothing was saved.');
        numbersLocked();
        KvellIdNumbers.raise(n);
    }

    /** DATA-65: "Jordan Lee already has ID number 12.", the name left out ("Another teacher") when the holder is at a location this admin can't open (ACCESS-42). */
    private static String alreadyHas(KvellIdNumbers.Holder h) {
        String who = h.name;
        if (h.teacherId != null) {
            who = 'Another ' + word('teacher', 'teacher');
            // Of one person's jobs, the one this admin can open, so nothing says there is another.
            List<Id> theirs = KvellPersonJobs.sameAs(h.teacherId);
            Map<Id, Kvell_Teacher__c> shown = new Map<Id, Kvell_Teacher__c>([SELECT Name, Center__c FROM Kvell_Teacher__c WHERE Id IN :theirs WITH USER_MODE]);
            for (Id one : theirs) {
                Kvell_Teacher__c t = shown.get(one);
                if (t == null || KvellLocations.isRefused(t.Center__c)) continue;
                who = String.isBlank(t.Name) ? '(no name)' : t.Name.trim();
                break;
            }
        }
        return who + ' already has ID number ' + h.held + '.'; // the job named may not have it yet (DATA-81)
    }

    /**
     * DATA-72: while someone has several jobs, the number of one of them isn't changed by itself: never by Undo, and otherwise only by
     * someone whose change goes to every job (detailsToEveryJob). Asked with the teacher and the series' record held, so a join under way
     * is either saved by then or waits, and then finds this change.
     */
    private static void numberStays(Id teacherId, SObject current, Object given, Boolean isUndo) {
        String was = KvellIdNumbers.tidy(current.get('Employee_Number__c'));
        String idNumber = KvellIdNumbers.tidy(given);
        if (was == null ? idNumber == null : was.equals(idNumber)) return;
        if (!KvellPersonJobs.isJoined(teacherId) || (!isUndo && KvellPersonJobs.isOpenEverywhere(teacherId))) return;
        throw new RefusalException(NUMBER_STAYS + (isUndo ? 'Nothing was undone.' : 'Nothing was saved.'));
    }

    /**
     * DATA-64, DATA-65: a teacher about to be made keeps the number it has, trimmed, or is given the next one
     * when it has none; one that another teacher holds is refused. (A Kvell file's teachers are numbered together, `fillNumbers`.)
     */
    private static void numbered(SObject record, Map<String, Object> after) {
        numbersLocked();
        String idNumber = KvellIdNumbers.tidy(record.get('Employee_Number__c'));
        String name = KvellIdNumbers.tidy(record.get('Name'));
        if (idNumber != null) {
            KvellIdNumbers.Holder held = KvellIdNumbers.holder(null, idNumber);
            if (held != null) throw new RefusalException(alreadyHas(held));
        }
        if (idNumber == null) idNumber = madeNumber(null);
        KvellIdNumbers.hold(null, name == null ? '(no name)' : name, idNumber);
        record.put('Employee_Number__c', idNumber);
        if (after != null) after.put('Employee_Number__c', idNumber);
    }

    /**
     * FILE-21: the numbers of the teachers a Kvell file brings, in the file's order. A number the file holds is kept
     * unless a teacher (or an earlier row of the file) holds it. Those kept are held first, then the rest (none given, or held)
     * are given the next numbers, so a number typed in the file is never displaced by one made for another (DATA-66).
     */
    private static List<String> fillNumbers(List<Object> given, List<Boolean> erased) {
        numbersLocked();
        Set<String> kept = new Set<String>();
        List<String> typedNumbers = new List<String>();
        for (Integer i = 0; i < given.size(); i++) {
            Map<String, Object> r = (Map<String, Object>) given[i];
            Map<String, Object> fields = r.get('fields') instanceof Map<String, Object> ? (Map<String, Object>) r.get('fields') : new Map<String, Object>();
            String typed = KvellIdNumbers.tidy(fields.get('Employee_Number__c'));
            if (erased[i] || typed == null || KvellIdNumbers.holder(null, typed) != null || kept.contains(typed.toLowerCase())) {
                typedNumbers.add(null);
            } else {
                kept.add(typed.toLowerCase());
                typedNumbers.add(typed);
            }
        }
        List<String> numbers = new List<String>();
        for (Integer i = 0; i < given.size(); i++) {
            if (erased[i]) {
                numbers.add(null); // DATA-67: an erased person stays with no number
                continue;
            }
            String idNumber = typedNumbers[i] == null ? madeNumber(kept) : typedNumbers[i];
            Map<String, Object> r = (Map<String, Object>) given[i];
            KvellIdNumbers.hold(null, name(r, 'Kvell_Teacher__c'), idNumber);
            numbers.add(idNumber);
        }
        return numbers;
    }

    /**
     * DATA-65: the number a change sets on a teacher, trimmed: never empty (an Undo that would put an empty one back is refused too),
     * and never one another teacher holds; the teacher's own, as it is now, is never refused. What a joined person gives up is nobody's from
     * here on, at their other jobs too, which get the new one at the change's end (DATA-81): a later step may give it to someone else.
     */
    private static Object renumbered(Id teacherId, SObject current, Object given, String name) {
        numbersLocked();
        numberStays(teacherId, current, given, false);
        String idNumber = KvellIdNumbers.tidy(given);
        if (idNumber == null) throw new RefusalException('Every ' + word('teacher', 'teacher') + ' needs an ID number.');
        String now = KvellIdNumbers.tidy(current.get('Employee_Number__c'));
        if (now == null || !KvellIdNumbers.same(now, idNumber)) {
            KvellIdNumbers.Holder held = KvellIdNumbers.holder(teacherId, idNumber);
            if (held != null) throw new RefusalException(alreadyHas(held));
        }
        if (now == null || !now.equals(idNumber)) for (Id job : KvellPersonJobs.sameAs(teacherId)) KvellIdNumbers.release(job);
        KvellIdNumbers.release(teacherId);
        KvellIdNumbers.hold(teacherId, name, idNumber);
        return idNumber;
    }

    // ---------- a person's details, at every job (DATA-81) ----------

    /** Said to whoever undid a change that went to every job, and in no history. */
    private static final String ONLY_HERE = ' Put back here only: their other jobs keep the change.';

    /**
     * What this change altered of a person's name, email, mobile or ID number goes to their other jobs too, when whoever makes it opens the
     * department of every one: in this save, or none of it, with a line in each department's own history that says only that. From anyone
     * else it stays where it was made, and nothing says there is another job.
     *
     * Who is joined is asked with the teachers this change names held (forNobodyErased), so a join is either saved by then or waits. Their
     * other jobs can be known only after that, so they are locked next, all in one query: two such changes that begin at two jobs of one
     * person could each wait for the other, and then one of them is refused as busy, with nothing saved.
     */
    private static void detailsToEveryJob(List<Map<String, Object>> touched, Datetime seen) {
        Map<Id, Map<String, Object>> given = new Map<Id, Map<String, Object>>(); // another job -> what the one here was given
        for (Map<String, Object> e : touched) {
            List<String> details = KvellPersonJobs.changedDetails(e);
            if (details.isEmpty()) continue;
            Id teacherId = (Id) e.get('id');
            if (!KvellPersonJobs.isJoined(teacherId) || !KvellPersonJobs.isOpenEverywhere(teacherId)) continue;
            for (Id job : KvellPersonJobs.sameAs(teacherId)) {
                if (job == teacherId) continue;
                if (!given.containsKey(job)) given.put(job, new Map<String, Object>());
                for (String field : details) given.get(job).put(field, ((Map<String, Object>) e.get('after')).get(field));
            }
        }
        if (given.isEmpty()) return;
        Set<String> names = KvellPersonJobs.DETAILS.keySet().clone();
        names.add('Center__c');
        Map<Id, SObject> held;
        try {
            held = lockedAll('Kvell_Teacher__c', new List<Id>(given.keySet()), names);
        } catch (QueryException e) {
            if (!isBusy(e)) throw e;
            throw new RefusalException(busyText('Nothing was saved.'));
        }
        List<Kvell_Teacher__c> changed = new List<Kvell_Teacher__c>();
        List<Kvell_Change__c> lines = new List<Kvell_Change__c>();
        for (Id job : given.keySet()) {
            Kvell_Teacher__c now = (Kvell_Teacher__c) held.get(job);
            if (now == null) throw new RefusalException('That change couldn\'t be made. Nothing was saved.');
            Kvell_Teacher__c record = new Kvell_Teacher__c(Id = job);
            Map<String, Object> before = new Map<String, Object>();
            Map<String, Object> after = new Map<String, Object>();
            for (String field : KvellPersonJobs.DETAILS.keySet()) {
                if (!given.get(job).containsKey(field) || KvellPersonJobs.isAlike(now.get(field), given.get(job).get(field))) continue;
                before.put(field, now.get(field));
                record.put(field, given.get(job).get(field));
                after.put(field, record.get(field));
            }
            if (after.isEmpty()) continue; // it is so there already
            if (seen != null && savedSince(now, seen)) throw new ChangedSinceException(changedText(now, now.Name, 'Nothing was saved.'));
            changed.add(record);
            String said = KvellPersonJobs.called(new List<String>(after.keySet())) + ' changed';
            lines.add(lineOf(now.Center__c, said.left(1).toUpperCase('en_US') + said.substring(1), 'Teachers', 'Changed', null,
                new List<Map<String, Object>>{ entry('Kvell_Teacher__c', job, 'update', now.Name, before, after) }, null, null));
        }
        if (changed.isEmpty()) return;
        update as user changed;
        insert as user lines; // no times to work out again for these alone (KvellElsewhere.mark)
    }

    /** Whether another job of theirs still has what this record of a history's line gave them, for someone who opens every one: Undo puts back this one's alone. */
    private static Boolean staysAtOthers(Map<String, Object> e) {
        List<String> details = KvellPersonJobs.changedDetails(e);
        if (details.isEmpty()) return false;
        Id teacherId = (Id) e.get('id');
        if (!KvellPersonJobs.isJoined(teacherId) || !KvellPersonJobs.isOpenEverywhere(teacherId)) return false;
        for (Id job : KvellPersonJobs.sameAs(teacherId)) {
            if (job == teacherId) continue;
            Kvell_Teacher__c other = KvellPersonJobs.teachersOfJobs().get((String) job);
            for (String field : details) if (KvellPersonJobs.isAlike(other.get(field), ((Map<String, Object>) e.get('after')).get(field))) return true;
        }
        return false;
    }

    // ---------- many of one kind at once ----------

    /** Removed on their own, since each takes other records with it (ACT-68, ACT-75, ROOMS-47). */
    private static final Set<String> REMOVED_ALONE = new Set<String>{ 'Kvell_Program__c', 'Kvell_Program_Day__c', 'Kvell_Age_Group__c', 'Kvell_Cover__c', 'Kvell_Center__c' };
    @TestVisible
    private static Integer MOST_TOGETHER = 200;

    /**
     * Which steps may go together, as one insert, update or delete with one query for their checks, so a
     * change of many records (a school calendar's days and their events, SETUP-153) stays within what
     * Salesforce allows in one save: "create:<object>", "update:<object>" or "delete:<object>", or null
     * for a step that goes on its own.
     */
    private static String kindTogether(Map<String, Object> step) {
        String op = (String) step.get('op');
        String o = (String) step.get('o');
        if (o == null || !OBJECTS.contains(o) || o == 'Kvell_Center__c' || o == 'Kvell_Cover__c') return null;
        if (op == 'create') return 'create:' + o;
        if (op == 'update' && o != 'Kvell_Program_Day__c') return 'update:' + o;
        if (op == 'delete' && !REMOVED_ALONE.contains(o)) return 'delete:' + o;
        return null;
    }

    /** A step joins those before it unless it names one of them (by "@ref" or id), or there are enough already. */
    private static Boolean fitsWith(Map<String, Object> step, List<Map<String, Object>> together) {
        if (together.size() >= MOST_TOGETHER) return false;
        Set<String> named = new Set<String>();
        for (Map<String, Object> t : together) {
            if (t.get('ref') != null) named.add('@' + t.get('ref'));
            if (t.get('id') != null) named.add(String.valueOf(t.get('id')));
        }
        if (step.get('id') != null && named.contains(String.valueOf(step.get('id')))) return false;
        Map<String, Object> given = step.get('fields') instanceof Map<String, Object> ? (Map<String, Object>) step.get('fields') : new Map<String, Object>();
        for (Object v : given.values()) if (v instanceof String && named.contains((String) v)) return false;
        return true;
    }

    /** A record this change makes is given no links: nothing to read or save (a school calendar's day for the whole center). */
    private static Boolean nothingToLink(Map<String, Object> step, Set<String> making, Set<String> linked) {
        String parent = String.valueOf(step.get('parent'));
        Boolean none = !(step.get('wanted') instanceof List<Object>) || ((List<Object>) step.get('wanted')).isEmpty();
        return none && making.contains(parent) && !linked.contains(parent);
    }

    /** Steps of one kind, done together; one alone as ever. Each step's records keep the file and row it came from (IMPORT-15). */
    private static List<Map<String, Object>> doTogether(List<Map<String, Object>> steps, Datetime seen, Map<String, Id> made) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        if (steps.isEmpty()) return out;
        String op = (String) steps[0].get('op');
        List<List<Map<String, Object>>> each = new List<List<Map<String, Object>>>();
        if (steps.size() == 1) {
            Map<String, Object> step = steps[0];
            each.add(op == 'create' ? new List<Map<String, Object>>{ create(step, made) }
                : op == 'update' ? new List<Map<String, Object>>{ changeRecord(step, seen, made) } : remove(step, seen, made));
        } else {
            each = op == 'create' ? createMany(steps, made) : op == 'update' ? changeMany(steps, seen, made) : removeMany(steps, seen);
        }
        for (Integer i = 0; i < steps.size(); i++) {
            if (steps[i].get('from') instanceof String) {
                for (Map<String, Object> e : each[i]) e.put('from', KvellText.shorten((String) steps[i].get('from'), 200));
            }
            out.addAll(each[i]);
        }
        return out;
    }

    /** New records of one kind, as create makes each, in one insert. */
    private static List<List<Map<String, Object>>> createMany(List<Map<String, Object>> steps, Map<String, Id> made) {
        String o = objectOf(steps[0]);
        notACover(o);
        Map<String, Schema.SObjectField> fieldMap = fieldsOf(o);
        Map<String, Schema.DescribeFieldResult> known = new Map<String, Schema.DescribeFieldResult>();
        Schema.SObjectType objectType = Schema.getGlobalDescribe().get(o);
        Boolean owns = KvellLocations.ownsField(o);
        List<SObject> rows = new List<SObject>();
        List<Map<String, Object>> afters = new List<Map<String, Object>>();
        for (Map<String, Object> step : steps) {
            SObject record = objectType.newSObject();
            Map<String, Object> after = new Map<String, Object>();
            Map<String, Object> given = step.get('fields') instanceof Map<String, Object> ? (Map<String, Object>) step.get('fields') : new Map<String, Object>();
            for (String field : given.keySet()) {
                if (field == 'Id') continue;
                if (!known.containsKey(field)) known.put(field, describe(fieldMap, o, field));
                Schema.DescribeFieldResult f = known.get(field);
                notWhoOpens(o, f, 'Nothing was saved.');
                notErasedByHand(o, f, 'Nothing was saved.');
                record.put(field, typed(f, resolve(given.get(field), made)));
                after.put(f.getName(), plain(record.get(field))); // Salesforce's own spelling (HIST-27)
            }
            if (owns) {
                record.put('Center__c', here);
                after.put('Center__c', here);
            }
            if (o == 'Kvell_Teacher__c') numbered(record, after); // in the order of the steps (DATA-64)
            rows.add(record);
            afters.add(after);
        }
        insert as user rows;
        List<List<Map<String, Object>>> out = new List<List<Map<String, Object>>>();
        for (Integer i = 0; i < steps.size(); i++) {
            if (steps[i].get('ref') != null) made.put((String) steps[i].get('ref'), rows[i].Id);
            out.add(new List<Map<String, Object>>{ entry(o, rows[i].Id, 'create', name(steps[i], o), null, afters[i]) });
        }
        return out;
    }

    /** Records of one kind changed, as changeRecord changes each: locked and compared (D93) in one query, saved in one update. */
    private static List<List<Map<String, Object>>> changeMany(List<Map<String, Object>> steps, Datetime seen, Map<String, Id> made) {
        String o = objectOf(steps[0]);
        notACover(o);
        Map<String, Schema.SObjectField> fieldMap = fieldsOf(o);
        Map<String, Schema.DescribeFieldResult> known = new Map<String, Schema.DescribeFieldResult>();
        List<Id> ids = new List<Id>();
        List<List<String>> namesOf = new List<List<String>>();
        Set<String> all = new Set<String>();
        for (Map<String, Object> step : steps) {
            ids.add(idOf(step));
            Map<String, Object> given = step.get('fields') instanceof Map<String, Object> ? (Map<String, Object>) step.get('fields') : new Map<String, Object>();
            List<String> names = new List<String>();
            for (String field : given.keySet()) {
                if (field == 'Id' || field == 'Center__c') continue; // nothing moves to another location (D126)
                if (!known.containsKey(field)) known.put(field, describe(fieldMap, o, field));
                notWhoOpens(o, known.get(field), 'Nothing was saved.');
                notErasedByHand(o, known.get(field), 'Nothing was saved.');
                names.add(field);
            }
            namesOf.add(names);
            all.addAll(names);
        }
        Map<Id, SObject> current = lockedAll(o, ids, all);
        List<SObject> changed = new List<SObject>();
        List<List<Map<String, Object>>> out = new List<List<Map<String, Object>>>();
        for (Integer i = 0; i < steps.size(); i++) {
            Map<String, Object> step = steps[i];
            SObject now = current.get(ids[i]);
            if (now == null) throw new ChangedSinceException(name(step, o) + ' was removed by someone else. Nothing was saved.');
            if (seen != null && savedSince(now, seen)) throw new ChangedSinceException(changedText(now, name(step, o), 'Nothing was saved.'));
            Map<String, Object> given = (Map<String, Object>) step.get('fields');
            SObject record = Schema.getGlobalDescribe().get(o).newSObject(ids[i]);
            Map<String, Object> before = new Map<String, Object>();
            Map<String, Object> after = new Map<String, Object>();
            for (String field : namesOf[i]) {
                String stored = known.get(field).getName(); // Salesforce's own spelling, however it was sent (HIST-27)
                before.put(stored, plain(now.get(field)));
                Object value = resolve(given.get(field), made);
                if (o == 'Kvell_Teacher__c' && stored == 'Employee_Number__c') value = renumbered(ids[i], now, value, name(step, o));
                record.put(field, typed(known.get(field), value));
                after.put(stored, plain(record.get(field)));
            }
            if (!namesOf[i].isEmpty()) changed.add(record);
            out.add(new List<Map<String, Object>>{ entry(o, ids[i], 'update', name(step, o), before, after) });
        }
        if (!changed.isEmpty()) update as user changed;
        return out;
    }

    /** Records of one kind removed, as remove removes each (a special day's rooms with it): locked and compared in one query, removed in one delete. */
    private static List<List<Map<String, Object>>> removeMany(List<Map<String, Object>> steps, Datetime seen) {
        String o = objectOf(steps[0]);
        if (REMOVED_ALONE.contains(o)) throw new RefusalException('That change couldn\'t be made. Nothing was saved.');
        List<String> names = storedFields(o);
        List<Id> ids = new List<Id>();
        for (Map<String, Object> step : steps) ids.add(idOf(step));
        Map<Id, SObject> current = lockedAll(o, ids, new Set<String>(names));
        for (Integer i = 0; i < steps.size(); i++) {
            SObject now = current.get(ids[i]);
            if (now == null) throw new ChangedSinceException(name(steps[i], o) + ' was removed by someone else. Nothing was saved.');
            if (seen != null && savedSince(now, seen)) throw new ChangedSinceException(changedText(now, name(steps[i], o), 'Nothing was saved.'));
        }
        Map<Id, List<Kvell_Special_Day_Room__c>> roomsOf = new Map<Id, List<Kvell_Special_Day_Room__c>>();
        List<Kvell_Special_Day_Room__c> rooms = new List<Kvell_Special_Day_Room__c>();
        if (o == 'Kvell_Special_Day__c') {
            rooms = [
                SELECT Id, Special_Day__c, Room__c, Unique_Key__c FROM Kvell_Special_Day_Room__c WHERE Special_Day__c IN :ids WITH USER_MODE
            ];
            for (Kvell_Special_Day_Room__c l : rooms) {
                if (!roomsOf.containsKey(l.Special_Day__c)) roomsOf.put(l.Special_Day__c, new List<Kvell_Special_Day_Room__c>());
                roomsOf.get(l.Special_Day__c).add(l);
            }
        }
        List<List<Map<String, Object>>> out = new List<List<Map<String, Object>>>();
        List<SObject> gone = new List<SObject>();
        for (Integer i = 0; i < steps.size(); i++) {
            List<Map<String, Object>> each = new List<Map<String, Object>>();
            for (Kvell_Special_Day_Room__c l : roomsOf.containsKey(ids[i]) ? roomsOf.get(ids[i]) : new List<Kvell_Special_Day_Room__c>()) {
                each.add(entry('Kvell_Special_Day_Room__c', l.Id, 'delete', name(steps[i], o), linkFields(l), null));
            }
            Map<String, Object> before = new Map<String, Object>();
            for (String field : names) before.put(field, plain(current.get(ids[i]).get(field)));
            each.add(entry(o, ids[i], 'delete', name(steps[i], o), before, null));
            gone.add(Schema.getGlobalDescribe().get(o).newSObject(ids[i]));
            out.add(each);
        }
        if (!rooms.isEmpty()) delete as user rooms;
        delete as user gone;
        return out;
    }

    /** Records of one kind, locked, with the fields asked for and who changed each last, by id. */
    private static Map<Id, SObject> lockedAll(String o, List<Id> ids, Set<String> names) {
        Set<String> fields = new Set<String>{ 'Id', 'LastModifiedDate', 'LastModifiedById', 'LastModifiedBy.FirstName', 'LastModifiedBy.Name' };
        fields.addAll(names);
        return new Map<Id, SObject>(Database.queryWithBinds(
            'SELECT ' + String.join(new List<String>(fields), ', ') + ' FROM ' + o + ' WHERE Id IN :ids FOR UPDATE',
            new Map<String, Object>{ 'ids' => ids }, AccessLevel.USER_MODE
        ));
    }

    // ---------- a Kvell file (docs/protocol/file.md) ----------

    private static final Integer FILL_LIMIT = 200;

    /** A group that names a Kvell file being opened. */
    public static Boolean isFile(String groupId) {
        return groupId != null && groupId.startsWithIgnoreCase('file:');
    }

    /** Nothing has been done at this location but the signed-in admin opening this file. */
    public static Boolean onlyFrom(Id location, String groupId) {
        Id me = UserInfo.getUserId();
        return [SELECT COUNT() FROM Kvell_Change__c WHERE Center__c = :location AND Group__c = :groupId WITH USER_MODE] > 0
            && [SELECT COUNT() FROM Kvell_Change__c WHERE Center__c = :location AND (Group__c != :groupId OR CreatedById != :me) WITH USER_MODE] == 0;
    }

    /** FILE-10: the signed-in admin opened this location from a Kvell file, and nothing has been done there since, nor any request come in. */
    public static Boolean untouchedFromFile(Id location) {
        Id me = UserInfo.getUserId();
        List<Kvell_Change__c> last = [SELECT Group__c, CreatedDate FROM Kvell_Change__c WHERE Center__c = :location WITH USER_MODE ORDER BY CreatedDate DESC, Id DESC LIMIT 1];
        if (last.isEmpty() || !isFile(last[0].Group__c) || !onlyFrom(location, last[0].Group__c)) return false;
        // Not everything is in the history: not a change made in Salesforce's own pages, nor a request that came in.
        // DATA-73: someone there joined with a job elsewhere counts as a change too, which neither may show.
        return !KvellLocations.changedSince(location, last[0].CreatedDate, new Set<String>()) && requestsFromFile(location) && !KvellPersonJobs.isAnyoneJoinedAt(location);
    }

    @TestVisible
    private static Integer ENTRIES_AT_ONCE = 20; // each may name 200 records

    /** Every time-off request at this location came out of the file, not in while it was being opened. */
    private static Boolean requestsFromFile(Id location) {
        Set<Id> left = KvellLocations.requestsAt(location);
        Id after = null;
        while (!left.isEmpty()) {
            List<Kvell_Change__c> entries = after == null
                ? [SELECT Id, Records__c FROM Kvell_Change__c WHERE Center__c = :location WITH USER_MODE ORDER BY Id LIMIT :ENTRIES_AT_ONCE]
                : [SELECT Id, Records__c FROM Kvell_Change__c WHERE Center__c = :location AND Id > :after WITH USER_MODE ORDER BY Id LIMIT :ENTRIES_AT_ONCE];
            if (entries.isEmpty()) return false;
            for (Kvell_Change__c e : entries) {
                after = e.Id;
                if (e.Records__c == null || !e.Records__c.contains('Kvell_Request__c')) continue;
                for (Object r : (List<Object>) JSON.deserializeUntyped(e.Records__c)) left.remove(KvellLocations.idOf(((Map<String, Object>) r).get('id')));
            }
        }
        return true;
    }

    /** FILE-10: a change that says it opens a Kvell file does nothing else, so no other change passes for the file's. */
    private static void onlyOpening(List<Object> steps) {
        for (Object raw : steps) {
            Map<String, Object> step = (Map<String, Object>) raw;
            if (step.get('op') != 'fill' && !(step.get('op') == 'create' && step.get('o') == 'Kvell_Center__c')) {
                throw new RefusalException('That change couldn\'t be made. Nothing was saved.');
            }
        }
    }

    /**
     * FILE-5: one kind of record from a Kvell file, many at once, only into the location that file
     * made and nothing else has touched. Each entry keeps the file's own name for the record (`from`),
     * so opening can go on after a failure (FILE-8), and none of what it holds: the file has that.
     */
    private static List<Map<String, Object>> fill(Map<String, Object> step, String groupId, Map<String, Id> made) {
        if (!isFile(groupId) || !onlyFrom(here, groupId)) {
            throw new RefusalException('This ' + word('location', 'location') + ' has been changed since, so the file can\'t be added to it. Nothing was saved.');
        }
        String o = objectOf(step);
        List<Object> given = step.get('records') instanceof List<Object> ? (List<Object>) step.get('records') : new List<Object>();
        if (o == 'Kvell_Center__c' || given.isEmpty() || given.size() > FILL_LIMIT) throw new RefusalException('That change couldn\'t be made. Nothing was saved.');
        Map<String, Schema.SObjectField> fieldMap = fieldsOf(o);
        Map<String, Schema.DescribeFieldResult> known = new Map<String, Schema.DescribeFieldResult>();
        Schema.SObjectType kind = Schema.getGlobalDescribe().get(o);
        Boolean owns = KvellLocations.ownsField(o);
        Boolean teachers = o == 'Kvell_Teacher__c';
        // FILE-22: a file's erased people come in erased, with no details and no number, for anyone who may open a file.
        List<Boolean> erased = new List<Boolean>();
        for (Object raw : given) {
            Object fieldsGiven = ((Map<String, Object>) raw).get('fields');
            Object mark = null;
            if (teachers && fieldsGiven instanceof Map<String, Object>) {
                // Any letter case, as Salesforce takes a field's name.
                for (String key : ((Map<String, Object>) fieldsGiven).keySet()) if (key.equalsIgnoreCase('Erased__c')) mark = ((Map<String, Object>) fieldsGiven).get(key);
            }
            erased.add(mark instanceof Boolean && (Boolean) mark);
        }
        List<SObject> rows = new List<SObject>();
        List<String> numbers = teachers ? fillNumbers(given, erased) : null; // FILE-21
        for (Integer at = 0; at < given.size(); at++) {
            Map<String, Object> r = (Map<String, Object>) given[at];
            SObject record = kind.newSObject();
            Map<String, Object> fields = (Map<String, Object>) r.get('fields');
            for (String field : fields.keySet()) {
                if (field == 'Id' || field == 'Center__c') continue;
                if (teachers && field.equalsIgnoreCase('Erased__c')) continue; // set below, by KvellErase alone
                if (!known.containsKey(field)) known.put(field, describe(fieldMap, o, field));
                record.put(field, typed(known.get(field), fields.get(field)));
            }
            if (owns) record.put('Center__c', here);
            if (o == 'Kvell_Teacher__c') record.put('Employee_Number__c', numbers[at]);
            rows.add(record);
        }
        try {
            insert as user rows;
        } catch (DmlException e) {
            Map<String, Object> bad = (Map<String, Object>) given[e.getDmlIndex(0)];
            // Said to the admin more fully than the history keeps it.
            throw new RefusalException((bad.get('called') instanceof String ? (String) bad.get('called') : name(bad, o)) + ' couldn\'t be brought in: ' + KvellAnswers.refusedSave(e));
        }
        Set<Id> keptErased = new Set<Id>();
        for (Integer i = 0; i < rows.size(); i++) if (teachers && erased[i]) keptErased.add(rows[i].Id);
        if (!keptErased.isEmpty()) KvellErase.keepErased(here, groupId, keptErased);
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (Integer i = 0; i < rows.size(); i++) {
            Map<String, Object> r = (Map<String, Object>) given[i];
            Map<String, Object> e = entry(o, rows[i].Id, 'create', name(r, o), null, null);
            e.put('from', (String) r.get('ref'));
            out.add(e);
            made.put((String) r.get('ref'), rows[i].Id);
        }
        return out;
    }

    /** A record changed: locked, compared with when the admin read it (D93), then saved. */
    private static Map<String, Object> changeRecord(Map<String, Object> step, Datetime seen, Map<String, Id> made) {
        String o = objectOf(step);
        notACover(o);
        Id id = idOf(step);
        Map<String, Schema.SObjectField> fieldMap = fieldsOf(o);
        Map<String, Object> given = step.get('fields') instanceof Map<String, Object> ? (Map<String, Object>) step.get('fields') : new Map<String, Object>();
        List<String> names = new List<String>();
        for (String field : given.keySet()) {
            if (field == 'Id' || field == 'Center__c') continue; // nothing moves to another location (D126)
            notWhoOpens(o, describe(fieldMap, o, field), 'Nothing was saved.');
            notErasedByHand(o, describe(fieldMap, o, field), 'Nothing was saved.');
            names.add(field);
        }
        SObject current = locked(o, id, names, name(step, o), 'Nothing was saved.');
        if (seen != null && savedSince(current, seen)) {
            throw new ChangedSinceException(changedText(current, name(step, o), 'Nothing was saved.'));
        }
        SObject record = Schema.getGlobalDescribe().get(o).newSObject(id);
        Map<String, Object> before = new Map<String, Object>();
        Map<String, Object> after = new Map<String, Object>();
        for (String field : names) {
            Schema.DescribeFieldResult f = describe(fieldMap, o, field);
            String stored = f.getName(); // Salesforce's own spelling, however it was sent (HIST-27)
            before.put(stored, plain(current.get(field)));
            Object value = resolve(given.get(field), made);
            if (o == 'Kvell_Teacher__c' && stored == 'Employee_Number__c') value = renumbered(id, current, value, name(step, o));
            record.put(field, typed(f, value));
            after.put(stored, plain(record.get(field)));
        }
        if (!names.isEmpty()) update as user record;
        return entry(o, id, 'update', name(step, o), before, after);
    }

    /**
     * A record removed: locked and compared first. A special day's rooms go with it, each in the
     * history, so undoing it puts the day back with its rooms (never as the whole center closed).
     */
    private static List<Map<String, Object>> remove(Map<String, Object> step, Datetime seen, Map<String, Id> made) {
        String o = objectOf(step);
        if (o == 'Kvell_Center__c') throw new RefusalException('A ' + word('location', 'location') + ' is removed in Setup, on its own. Nothing was saved.');
        Id id = idOf(step);
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        if (takenOff.contains(id)) return out; // a cover this change already took off with its program day (ACT-75)
        List<String> names = storedFields(o);
        SObject current = locked(o, id, names, name(step, o), 'Nothing was saved.');
        if (seen != null && savedSince(current, seen)) {
            throw new ChangedSinceException(changedText(current, name(step, o), 'Nothing was saved.'));
        }
        if (o == 'Kvell_Program__c') out.addAll(removeProgramDays(id, name(step, o)));
        if (o == 'Kvell_Program_Day__c') out.addAll(coversTakenOff(current, null, seen, name(step, o)));
        if (o == 'Kvell_Age_Group__c') out.addAll(ageGroupLetGo(id, seen, name(step, o)));
        if (o == 'Kvell_Special_Day__c') {
            List<Kvell_Special_Day_Room__c> rooms = [
                SELECT Id, Special_Day__c, Room__c, Unique_Key__c FROM Kvell_Special_Day_Room__c WHERE Special_Day__c = :id WITH USER_MODE
            ];
            for (Kvell_Special_Day_Room__c l : rooms) {
                out.add(entry('Kvell_Special_Day_Room__c', l.Id, 'delete', name(step, o), linkFields(l), null));
            }
            if (!rooms.isEmpty()) delete as user rooms;
        }
        Map<String, Object> before = new Map<String, Object>();
        for (String field : names) before.put(field, plain(current.get(field)));
        SObject gone = Schema.getGlobalDescribe().get(o).newSObject(id);
        delete as user gone;
        out.add(entry(o, id, 'delete', name(step, o), before, null));
        return out;
    }

    /**
     * ACT-68: a special program removed takes the days it is placed on with it, each kept in the
     * history so Undo puts the program back with its days. A program a cover staffs is never
     * removed: the covers would be left naming nothing, so it is refused in plain words.
     */
    private static List<Map<String, Object>> removeProgramDays(Id programId, String label) {
        if ([SELECT COUNT() FROM Kvell_Cover__c WHERE Program__c = :programId WITH USER_MODE] > 0) {
            throw new RefusalException(label + ' still has ' + word('cover', 'cover') + 's. Remove them first, or make it inactive.');
        }
        List<String> names = storedFields('Kvell_Program_Day__c');
        List<SObject> days = Database.queryWithBinds(
            'SELECT Id, ' + String.join(names, ', ') + ' FROM Kvell_Program_Day__c WHERE Program__c = :programId FOR UPDATE',
            new Map<String, Object>{ 'programId' => programId }, AccessLevel.USER_MODE
        );
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (SObject d : days) {
            Map<String, Object> before = new Map<String, Object>();
            for (String field : names) before.put(field, plain(d.get(field)));
            out.add(entry('Kvell_Program_Day__c', d.Id, 'delete', label, before, null));
        }
        if (!days.isEmpty()) delete as user days;
        return out;
    }

    /**
     * ROOMS-47 (D114): an age group removed takes its room links with it and is cleared from the
     * special programs that name it, each kept in the history, so Undo brings back the age group with
     * its rooms' links and the programs' age group. A link or program changed since the admin's
     * records were read is refused, with nothing saved (D93). Those rooms then have no age group,
     * and those programs no need until one is chosen (R12, R28).
     */
    private static List<Map<String, Object>> ageGroupLetGo(Id ageGroupId, Datetime seen, String label) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        List<Kvell_Room_Age_Group__c> links = [
            SELECT Id, Room__c, Room__r.Name, Age_Group__c, Unique_Key__c, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
            FROM Kvell_Room_Age_Group__c WHERE Age_Group__c = :ageGroupId WITH USER_MODE FOR UPDATE
        ];
        for (Kvell_Room_Age_Group__c l : links) {
            String room = l.Room__r == null || String.isBlank(l.Room__r.Name) ? '(no name)' : l.Room__r.Name.trim();
            if (seen != null && savedSince(l, seen)) throw new ChangedSinceException(changedText(l, room, 'Nothing was saved.'));
            out.add(entry('Kvell_Room_Age_Group__c', l.Id, 'delete', label, linkFields(l), null));
        }
        List<Kvell_Program__c> programs = [
            SELECT Id, Name, Age_Group__c, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
            FROM Kvell_Program__c WHERE Age_Group__c = :ageGroupId WITH USER_MODE FOR UPDATE
        ];
        List<Kvell_Program__c> cleared = new List<Kvell_Program__c>();
        for (Kvell_Program__c p : programs) {
            String program = String.isBlank(p.Name) ? '(no name)' : p.Name.trim();
            if (seen != null && savedSince(p, seen)) throw new ChangedSinceException(changedText(p, program, 'Nothing was saved.'));
            out.add(entry('Kvell_Program__c', p.Id, 'update', program,
                new Map<String, Object>{ 'Age_Group__c' => p.Age_Group__c }, new Map<String, Object>{ 'Age_Group__c' => null }));
            cleared.add(new Kvell_Program__c(Id = p.Id, Age_Group__c = null));
        }
        if (!links.isEmpty()) delete as user links;
        if (!cleared.isEmpty()) update as user cleared;
        return out;
    }

    /** The covers this change has taken off with a program day, so a step naming one again is done (ACT-75). */
    private static Set<Id> takenOff = new Set<Id>();

    /** ACT-75: a placed day changed so it runs on fewer dates (its repeat shortened, a date taken off) takes those dates' covers with it. */
    private static List<Map<String, Object>> programDayChanged(Map<String, Object> step, Datetime seen, Map<String, Id> made) {
        String o = 'Kvell_Program_Day__c';
        Map<String, Schema.SObjectField> fieldMap = fieldsOf(o);
        SObject current = locked(o, idOf(step), storedFields(o), name(step, o), 'Nothing was saved.');
        // The day itself first, so a day changed since is named before any of its covers.
        if (seen != null && savedSince(current, seen)) {
            throw new ChangedSinceException(changedText(current, name(step, o), 'Nothing was saved.'));
        }
        SObject after = current.clone(true, true);
        Map<String, Object> given = step.get('fields') instanceof Map<String, Object> ? (Map<String, Object>) step.get('fields') : new Map<String, Object>();
        for (String field : given.keySet()) {
            if (field != 'Id') after.put(field, typed(describe(fieldMap, o, field), resolve(given.get(field), made)));
        }
        return coversTakenOff(current, after, seen, name(step, o));
    }

    /**
     * ACT-75: the covers for a program on the dates a placed day stops running on (`after` is null when
     * it is removed), a date another of its placed days still runs on left out, each removed into the
     * history so Undo brings it back. Found in Salesforce, so covers beyond the dates a screen holds go
     * too; one changed since the admin read their records is refused, as any change is (D93). One of an erased person's,
     * or standing in for them, refuses the whole change (HIST-35), naming the program by its own name.
     */
    private static List<Map<String, Object>> coversTakenOff(SObject before, SObject after, Datetime seen, String label) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        Id programId = (Id) before.get('Program__c');
        Date first = (Date) before.get('Date__c');
        if (programId == null || first == null) return out;
        if (after != null && after.get('Program__c') != programId) after = null;
        Date last = before.get('Repeat_Until__c') == null ? first : (Date) before.get('Repeat_Until__c');
        Boolean repeats = repeatsOn(before);
        Id dayId = before.Id;
        List<Kvell_Program_Day__c> others = [
            SELECT Id, Date__c, Repeat_Until__c, Skipped_Dates__c FROM Kvell_Program_Day__c WHERE Program__c = :programId AND Id != :dayId WITH USER_MODE
        ];
        // The teachers of the covers to be taken off, read without a lock and locked first (teachers before covers, as KvellErase
        // takes its locks), so an erasure running at this moment is waited for and then seen (HIST-35). One query
        // for them, none in a loop; none for the teachers or the covers below when no cover is to be taken off (nothing is then
        // done, as before). A cover found below that names a teacher not locked here is refused as busy.
        Set<Id> teachers = new Set<Id>();
        Boolean taking = false;
        for (Kvell_Cover__c c : [
            SELECT Id, Date__c, Teacher__c, Stands_In_For__c FROM Kvell_Cover__c
            WHERE Program__c = :programId AND Date__c >= :first AND Date__c <= :last WITH USER_MODE
        ]) {
            if (!runsOn(before, c.Date__c) || runsOn(after, c.Date__c)) continue;
            Boolean stillRuns = false;
            for (Kvell_Program_Day__c other : others) stillRuns = stillRuns || runsOn(other, c.Date__c);
            if (stillRuns) continue;
            taking = true;
            if (c.Teacher__c != null) teachers.add(c.Teacher__c);
            if (c.Stands_In_For__c != null) teachers.add(c.Stands_In_For__c);
        }
        if (!taking) return out; // nothing to take off: no teachers to lock and no locking covers query
        Set<Id> erased = erasedLocked(teachers, 'Nothing was saved.');
        List<String> names = storedFields('Kvell_Cover__c');
        List<SObject> covers = Database.queryWithBinds(
            'SELECT Id, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name, Teacher__r.Name, '
                + String.join(names, ', ')
                + ' FROM Kvell_Cover__c WHERE Program__c = :programId AND Date__c >= :first AND Date__c <= :last FOR UPDATE',
            new Map<String, Object>{ 'programId' => programId, 'first' => first, 'last' => last }, AccessLevel.USER_MODE
        );
        List<SObject> gone = new List<SObject>();
        for (SObject c : covers) {
            Date day = (Date) c.get('Date__c');
            if (!runsOn(before, day) || runsOn(after, day)) continue;
            Boolean stillRuns = false;
            for (Kvell_Program_Day__c other : others) stillRuns = stillRuns || runsOn(other, day);
            if (stillRuns) continue;
            if (coverOfErased(c, teachers, erased)) throw new RefusalException(pastCoversErased(programId, repeats)); // HIST-35
            SObject teacher = c.getSObject('Teacher__r');
            String who = teacher == null || String.isBlank((String) teacher.get('Name')) ? '(no name)' : ((String) teacher.get('Name')).trim();
            String coverLabel = who + '\'s ' + word('cover', 'cover') + ' in ' + label + ' on ' + day.format();
            if (seen != null && savedSince(c, seen)) throw new ChangedSinceException(changedText(c, coverLabel, 'Nothing was saved.'));
            Map<String, Object> fields = new Map<String, Object>();
            for (String field : names) fields.put(field, plain(c.get(field)));
            out.add(entry('Kvell_Cover__c', c.Id, 'delete', coverLabel, fields, null));
            gone.add(c);
            takenOff.add(c.Id);
        }
        out.addAll(standInsWith(gone, names, seen, programId, repeats, teachers, erased));
        if (!gone.isEmpty()) delete as user gone;
        return out;
    }

    /**
     * ACT-75, ACT-79 (D163): a program's cover taken off that is a piece of a stand-in takes the rest of
     * that stand-in's day with it (the same person in the same teacher's place that date), so a stand-in
     * is never split. Adds them to `gone`; their history entries are returned. One of an erased person's, or standing in
     * for them, refuses the whole change in the words of `programId`, the program whose day is taken off, and of `repeats`,
     * whether that day repeats (HIST-35). The rest of a stand-in's day is by the same person in the same absent teacher's
     * place as a cover taken off, so their teachers are among the `locked` ones, `erased` of them read for being erased.
     */
    private static List<Map<String, Object>> standInsWith(
        List<SObject> gone, List<String> names, Datetime seen, Id programId, Boolean repeats, Set<Id> locked, Set<Id> erased
    ) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        Set<String> sets = new Set<String>();
        Set<Id> absent = new Set<Id>();
        Set<Date> days = new Set<Date>();
        Set<Id> goneIds = new Set<Id>();
        for (SObject c : gone) {
            goneIds.add(c.Id);
            if (c.get('Stands_In_For__c') == null) continue;
            sets.add(c.get('Teacher__c') + ':' + c.get('Stands_In_For__c') + ':' + c.get('Date__c'));
            absent.add((Id) c.get('Stands_In_For__c'));
            days.add((Date) c.get('Date__c'));
        }
        if (sets.isEmpty()) return out;
        goneIds.addAll(takenOff);
        for (SObject c : Database.queryWithBinds(
            'SELECT Id, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name, Teacher__r.Name, '
                + 'Stands_In_For__r.Name, ' + String.join(names, ', ')
                + ' FROM Kvell_Cover__c WHERE Stands_In_For__c IN :absent AND Date__c IN :days AND Id NOT IN :goneIds FOR UPDATE',
            new Map<String, Object>{ 'absent' => absent, 'days' => days, 'goneIds' => goneIds }, AccessLevel.USER_MODE
        )) {
            if (!sets.contains(c.get('Teacher__c') + ':' + c.get('Stands_In_For__c') + ':' + c.get('Date__c'))) continue;
            if (coverOfErased(c, locked, erased)) throw new RefusalException(pastCoversErased(programId, repeats)); // HIST-35
            String coverLabel = ((String) c.getSObject('Teacher__r').get('Name')).trim() + '\'s ' + word('cover', 'cover') + ' in '
                + ((String) c.getSObject('Stands_In_For__r').get('Name')).trim() + '\'s place on ' + ((Date) c.get('Date__c')).format();
            if (seen != null && savedSince(c, seen)) throw new ChangedSinceException(changedText(c, coverLabel, 'Nothing was saved.'));
            Map<String, Object> fields = new Map<String, Object>();
            for (String field : names) fields.put(field, plain(c.get(field)));
            out.add(entry('Kvell_Cover__c', c.Id, 'delete', coverLabel, fields, null));
            gone.add(c);
            takenOff.add(c.Id);
        }
        return out;
    }

    /** R27, as R23: a placed day runs on its date, and weekly until its last date, except the days taken off. */
    @TestVisible
    private static Boolean runsOn(SObject d, Date day) {
        if (d == null || day == null || d.get('Date__c') == null) return false;
        String skipped = (String) d.get('Skipped_Dates__c');
        for (String s : String.isBlank(skipped) ? new List<String>() : skipped.split('[,;\\s]+')) { // as kvellRecords reads it
            if (s.trim() == String.valueOf(day).left(10)) return false;
        }
        Date first = (Date) d.get('Date__c');
        if (day == first) return true;
        Date until = (Date) d.get('Repeat_Until__c');
        return until != null && day > first && day <= until && Math.mod(first.daysBetween(day), 7) == 0;
    }

    /**
     * A room's age groups or a special day's rooms become exactly `wanted`, worked out from the links
     * Salesforce holds now (DATA-6); a link held twice comes down to one. Each new link carries its
     * key (DATA-8); one refused as a copy was just made by another admin, so it exists: done.
     */
    private static List<Map<String, Object>> links(Map<String, Object> step, Datetime seen, Map<String, Id> made) {
        String kind = (String) step.get('kind');
        Boolean rooms = kind == 'specialDayRooms';
        if (kind != 'roomAgeGroups' && !rooms) throw new RefusalException('That change couldn\'t be made. Nothing was saved.');
        Id parent = (Id) resolve(step.get('parent'), made);
        Set<String> wanted = new Set<String>();
        for (Object w : step.get('wanted') instanceof List<Object> ? (List<Object>) step.get('wanted') : new List<Object>()) wanted.add(String.valueOf(w));
        List<SObject> held = rooms
            ? (List<SObject>) [
                SELECT Id, Special_Day__c, Room__c, Unique_Key__c, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
                FROM Kvell_Special_Day_Room__c WHERE Special_Day__c = :parent WITH USER_MODE FOR UPDATE
            ]
            : (List<SObject>) [
                SELECT Id, Room__c, Age_Group__c, Unique_Key__c, LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
                FROM Kvell_Room_Age_Group__c WHERE Room__c = :parent WITH USER_MODE FOR UPDATE
            ];
        String o = rooms ? 'Kvell_Special_Day_Room__c' : 'Kvell_Room_Age_Group__c';
        String parentField = rooms ? 'Special_Day__c' : 'Room__c';
        String childField = rooms ? 'Room__c' : 'Age_Group__c';
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        List<SObject> gone = new List<SObject>();
        Set<String> kept = new Set<String>();
        for (SObject l : held) {
            if (seen != null && savedSince(l, seen)) {
                throw new ChangedSinceException(changedText(l, name(step, o), 'Nothing was saved.'));
            }
            String child = String.valueOf(l.get(childField));
            if (wanted.contains(child) && !kept.contains(child)) {
                kept.add(child);
                continue;
            }
            gone.add(l);
            out.add(entry(o, l.Id, 'delete', name(step, o), linkFields(l), null));
        }
        List<SObject> add = new List<SObject>();
        for (String child : wanted) {
            if (kept.contains(child)) continue;
            SObject l = Schema.getGlobalDescribe().get(o).newSObject();
            l.put(parentField, parent);
            l.put(childField, (Id) child);
            l.put('Unique_Key__c', parent + ':' + child);
            add.add(l);
        }
        if (!add.isEmpty()) {
            List<Database.SaveResult> results = Database.insert(add, false, AccessLevel.USER_MODE);
            for (Integer i = 0; i < results.size(); i++) {
                if (results[i].isSuccess()) {
                    out.add(entry(o, results[i].getId(), 'create', name(step, o), null, linkFields(add[i])));
                    continue;
                }
                Database.Error error = results[i].getErrors()[0];
                if (error.getStatusCode() == StatusCode.DUPLICATE_VALUE) continue; // DATA-8: it exists
                // As KvellAnswers.refusedSave: a record removed in plain words (D170), by its status code.
                throw new RefusalException(error.getStatusCode() == StatusCode.ENTITY_IS_DELETED ? KvellAnswers.REMOVED_SINCE : error.getMessage());
            }
        }
        if (!gone.isEmpty()) delete as user gone;
        return out;
    }

    private static Map<String, Object> linkFields(SObject l) {
        Map<String, Object> fields = new Map<String, Object>();
        for (String f : new List<String>{ 'Special_Day__c', 'Room__c', 'Age_Group__c', 'Unique_Key__c' }) {
            if (l.getSObjectType().getDescribe().fields.getMap().containsKey(f)) fields.put(f, l.get(f));
        }
        return fields;
    }

    // ---------- undo (R15) ----------

    /**
     * Undoes one of the admin's own changes: what it made is removed, what it changed is put back,
     * what it removed is made again (in the opposite order). A record someone changed after it is
     * never written over: the undo is refused, naming who and when, with nothing undone.
     */
    private static Map<String, Object> undo(String doneId, String location) {
        forgetShared(); // what an earlier change in this transaction read or locked is not this undo's
        KvellIdNumbers.reset();
        arrive(location, 'Nothing was undone.');
        List<Kvell_Change__c> found = [
            SELECT Id, Label__c, Area__c, Action__c, Records__c, Group__c, CreatedById, CreatedDate, Undoes__c, Center__c
            FROM Kvell_Change__c WHERE Id = :doneId WITH USER_MODE
        ];
        stay(doneId, 'Nothing was undone.');
        if (found.isEmpty()) throw new RefusalException('That change isn\'t in the history any more, so it can\'t be undone.');
        Kvell_Change__c done = found[0];
        if (done.CreatedById != UserInfo.getUserId()) throw new RefusalException('Only the admin who made a change can undo it.');
        if (done.Action__c == 'Sent') throw new RefusalException('Sent ' + word('messages', 'messages') + ' can\'t be taken back.');
        if (done.Undoes__c != null) throw new RefusalException('An undo can\'t be undone.');
        if (isFile(done.Group__c)) throw new RefusalException('Opening a Kvell file can\'t be undone.');
        if (![SELECT Id FROM Kvell_Change__c WHERE Undoes__c = :done.Id WITH USER_MODE LIMIT 1].isEmpty()) {
            throw new RefusalException('That change was already undone.');
        }
        if (done.Group__c == KvellErase.GROUP_ID) throw new RefusalException(NOT_UNDONE_ERASING); // HIST-28
        if (done.Group__c == KvellMove.GROUP_ID) throw new RefusalException(KvellMove.NOT_UNDONE);
        List<Object> records = (List<Object>) JSON.deserializeUntyped(String.isBlank(done.Records__c) ? '[]' : done.Records__c);
        undoneForNobodyErased(records); // HIST-28: it would bring a person's details back, or change them
        // DATA-64: an Undo that puts back a teacher's ID number locks the series' record before its first step, and after the teachers, as
        // every other change does: the other way round, it and one of those could each wait for the other.
        if (done.Records__c != null && done.Records__c.contains('Employee_Number__c')) numbersLocked();
        numberLegacy(); // DATA-66
        // HIST-8 (D288): undoing an add would remove a teacher or a room, which is never done; the admin makes them inactive instead.
        Boolean addedTeacher = false;
        Boolean addedRoom = false;
        for (Object item : records) {
            Map<String, Object> made = (Map<String, Object>) item;
            if (made.get('op') != 'create') continue;
            if (made.get('o') == 'Kvell_Teacher__c') addedTeacher = true;
            if (made.get('o') == 'Kvell_Room__c') addedRoom = true;
        }
        if (addedTeacher && addedRoom) throw new RefusalException('Adding ' + word('teachers', 'teachers') + ' or ' + word('rooms', 'rooms') + ' can\'t be undone. Make them inactive instead.');
        if (addedTeacher) throw new RefusalException('Adding ' + aWord('teacher', 'teacher') + ' can\'t be undone. Make them inactive instead.');
        if (addedRoom) throw new RefusalException('Adding ' + aWord('room', 'room') + ' can\'t be undone. Make it inactive instead.');
        stay(records, 'Nothing was undone.');
        Datetime since = done.CreatedDate;
        Map<String, Id> remade = new Map<String, Id>(); // an id removed by the change -> the record made again for it
        List<Map<String, Object>> touched = new List<Map<String, Object>>();
        // Records of one kind undone the same way, next to each other, go together (Salesforce's limits on one save).
        List<Map<String, Object>> together = new List<Map<String, Object>>();
        for (Integer i = records.size() - 1; i >= 0; i--) {
            Map<String, Object> r = (Map<String, Object>) records[i];
            String o = (String) r.get('o');
            if (!OBJECTS.contains(o)) throw new RefusalException('That change can\'t be undone.');
            if (o == 'Kvell_Center__c' && r.get('op') == 'create') {
                throw new RefusalException('Adding a ' + word('location', 'location') + ' can\'t be undone. An empty one can be removed in Setup.');
            }
            if (r.get('op') == 'whoOpens') {
                if (KvellAccessStore.movedOver()) throw new RefusalException(KvellAccess.IN_PEOPLE + ' Nothing was undone.');
                throw new RefusalException('That can\'t be undone here. You can change it in Setup.');
            }
            if (!together.isEmpty() && !undoneWith(r, together)) {
                touched.addAll(undoTogether(together, since, remade));
                together = new List<Map<String, Object>>();
            }
            together.add(r);
        }
        touched.addAll(undoTogether(together, since, remade));
        stay(touched, 'Nothing was undone.');
        KvellIdNumbers.flush();
        Boolean stays = false;
        for (Object item : records) if (!stays) stays = staysAtOthers((Map<String, Object>) item);
        Id entryId = log(here, ('Undid: ' + lowerFirst(done.Label__c)), done.Area__c, 'Undone', done.Group__c, touched, done.Id);
        return new Map<String, Object>{ 'entryId' => entryId, 'said' => 'Undone: ' + lowerFirst(done.Label__c) + '.' + (stays ? ONLY_HERE : ''), 'touched' => touched };
    }

    /** A record is undone with those before it when it is of their kind and undone their way, and names none of them. */
    private static Boolean undoneWith(Map<String, Object> r, List<Map<String, Object>> together) {
        Map<String, Object> first = together[0];
        if (together.size() >= MOST_TOGETHER || (String) r.get('o') != (String) first.get('o') || (String) r.get('op') != (String) first.get('op')) return false;
        Set<String> ids = new Set<String>();
        for (Map<String, Object> t : together) ids.add(String.valueOf(t.get('id')));
        if (ids.contains(String.valueOf(r.get('id')))) return false;
        Map<String, Object> before = r.get('before') instanceof Map<String, Object> ? (Map<String, Object>) r.get('before') : new Map<String, Object>();
        for (Object v : before.values()) if (v instanceof String && ids.contains((String) v)) return false;
        return true;
    }

    /**
     * Records of one kind undone together: what the change made removed, what it changed put back, what
     * it removed made again; each first locked and compared with when the change was made, in one query,
     * and saved in one insert, update or delete.
     */
    private static List<Map<String, Object>> undoTogether(List<Map<String, Object>> records, Datetime since, Map<String, Id> remade) {
        List<Map<String, Object>> touched = new List<Map<String, Object>>();
        if (records.isEmpty()) return touched;
        String o = (String) records[0].get('o');
        String op = (String) records[0].get('op');
        Map<String, Schema.SObjectField> fieldMap = fieldsOf(o);
        Schema.SObjectType objectType = Schema.getGlobalDescribe().get(o);
        if (op == 'create' || op == 'update') {
            List<Id> ids = new List<Id>();
            Set<String> names = new Set<String>();
            for (Map<String, Object> r : records) {
                ids.add((Id) r.get('id'));
                Map<String, Object> before = (Map<String, Object>) r.get('before');
                if (op == 'update' && before != null) names.addAll(before.keySet());
            }
            for (String field : names) notWhoOpens(o, describe(fieldMap, o, field), 'Nothing was undone.');
            Map<Id, SObject> current = lockedAll(o, ids, names);
            List<SObject> saves = new List<SObject>();
            for (Integer i = 0; i < records.size(); i++) {
                Map<String, Object> r = records[i];
                String label = (String) r.get('name');
                SObject now = current.get(ids[i]);
                if (now == null) throw new ChangedSinceException(label + ' was removed by someone else. Nothing was undone.');
                // Said before who changed it since, who may be someone where this admin can't look.
                if (op == 'update' && o == 'Kvell_Teacher__c' && names.contains('Employee_Number__c')) {
                    Map<String, Object> numbers = (Map<String, Object>) r.get('before');
                    if (numbers != null && numbers.containsKey('Employee_Number__c')) numberStays(ids[i], now, numbers.get('Employee_Number__c'), true);
                }
                if (savedSince(now, since)) throw new ChangedSinceException(changedText(now, label, 'Nothing was undone.'));
                if (op == 'create') {
                    Map<String, Object> was = new Map<String, Object>();
                    if (r.get('after') != null) was.putAll((Map<String, Object>) r.get('after'));
                    saves.add(objectType.newSObject(ids[i]));
                    touched.add(entry(o, ids[i], 'delete', label, was, null));
                } else {
                    Map<String, Object> before = (Map<String, Object>) r.get('before');
                    List<String> fields = new List<String>(before == null ? new Set<String>() : before.keySet());
                    SObject record = objectType.newSObject(ids[i]);
                    Map<String, Object> was = new Map<String, Object>();
                    for (String field : fields) {
                        was.put(field, plain(now.get(field)));
                        Object back = remapped(before.get(field), remade);
                        if (o == 'Kvell_Teacher__c' && field == 'Employee_Number__c') back = renumbered(ids[i], now, back, label);
                        record.put(field, typed(describe(fieldMap, o, field), back));
                    }
                    if (!fields.isEmpty()) saves.add(record);
                    touched.add(entry(o, ids[i], 'update', label, was, before));
                }
            }
            if (op == 'create') delete as user saves;
            else if (!saves.isEmpty()) update as user saves;
            return touched;
        }
        if (op != 'delete') return touched;
        List<SObject> rows = new List<SObject>();
        List<Map<String, Object>> made = new List<Map<String, Object>>();
        for (Map<String, Object> r : records) {
            Map<String, Object> before = (Map<String, Object>) r.get('before');
            SObject record = objectType.newSObject();
            Map<String, Object> was = new Map<String, Object>();
            for (String field : before.keySet()) {
                Schema.DescribeFieldResult f = describe(fieldMap, o, field);
                notWhoOpens(o, f, 'Nothing was undone.');
                if (!f.isCreateable()) continue;
                record.put(field, typed(f, remapped(before.get(field), remade)));
            }
            // A link made again carries the key of the records it now joins (DATA-8).
            if (fieldMap.containsKey('Unique_Key__c')) {
                Boolean dayRoom = o == 'Kvell_Special_Day_Room__c';
                record.put('Unique_Key__c', record.get(dayRoom ? 'Special_Day__c' : 'Room__c') + ':' + record.get(dayRoom ? 'Room__c' : 'Age_Group__c'));
            }
            if (KvellLocations.ownsField(o)) record.put('Center__c', here);
            if (o == 'Kvell_Cover__c' && record.get('Stands_In_For__c') != null) standInBack((Kvell_Cover__c) record);
            for (String field : before.keySet()) if (record.isSet(field)) was.put(field, plain(record.get(field)));
            rows.add(record);
            made.add(was);
        }
        insert as user rows;
        for (Integer i = 0; i < records.size(); i++) {
            remade.put((Id) records[i].get('id'), rows[i].Id);
            touched.add(entry(o, rows[i].Id, 'create', (String) records[i].get('name'), null, made[i]));
        }
        return touched;
    }

    /** ACT-78, ACT-81, ACT-82 (D163, D175): Undo puts a stand-in back only where they can still stand in. */
    private static void standInBack(Kvell_Cover__c c) {
        // The stand-in's own record first, then the absence (in standInFree), the order Put in locks them
        // in (cover()), so an Undo and a Put in at the same moment never wait on each other for good.
        Kvell_Teacher__c teacher = lockedTeacher(c.Teacher__c);
        standInFree(c, c.Stands_In_For__c, teacher.Name, true);
    }

    /** The teacher's name: the one known, else read (only when a refusal names them). */
    private static String teacherName(Id teacherId, String known) {
        if (known != null) return known;
        List<Kvell_Teacher__c> found = [SELECT Name FROM Kvell_Teacher__c WHERE Id = :teacherId WITH USER_MODE];
        return found.isEmpty() ? 'That ' + word('teacher', 'teacher') : found[0].Name;
    }

    /** A value naming a record removed earlier in this undo now names the record made again for it. */
    private static Object remapped(Object value, Map<String, Id> remade) {
        if (value instanceof String && remade.containsKey((String) value)) return remade.get((String) value);
        return value;
    }

    // ---------- history (R16) ----------

    /**
     * Writes one history entry for a change at a location, in the same save as the change: never edited or deleted
     * afterwards (ACCESS-20). Also used by sending messages, which can't be undone.
     */
    public static Id log(Id location, String label, String area, String action, String groupId, List<Map<String, Object>> touched, Id undoes) {
        return log(location, label, area, action, groupId, touched, undoes, null);
    }

    /** The same, for an import: `fromFile` says the file and rows it came from (IMPORT-15). */
    private static Id log(Id location, String label, String area, String action, String groupId, List<Map<String, Object>> touched, Id undoes, String fromFile) {
        Kvell_Change__c entry = lineOf(location, label, area, action, groupId, touched, undoes, fromFile);
        insert as user entry;
        // DATA-76: in the same save, whose times are to be worked out again, and which other locations are told something else.
        try {
            KvellElsewhere.mark(location, touched);
        } catch (QueryException e) {
            if (!isBusy(e)) throw e;
            throw new RefusalException(busyText(undoes == null ? 'Nothing was saved.' : 'Nothing was undone.'));
        }
        return entry.Id;
    }

    private static Kvell_Change__c lineOf(Id location, String label, String area, String action, String groupId, List<Map<String, Object>> touched, Id undoes, String fromFile) {
        String records = JSON.serialize(touched);
        if (records.length() > RECORDS_LENGTH) throw new RefusalException('That\'s too much to save at once. Please try it in smaller parts.');
        return new Kvell_Change__c(
            Center__c = location,
            Label__c = KvellText.shorten(String.isBlank(label) ? 'A change' : label, 255),
            Area__c = AREAS.contains(area) ? area : 'Setup',
            Action__c = ACTIONS.contains(action) ? action : 'Changed',
            Group__c = groupId == null ? null : groupId.left(40),
            Records__c = records,
            From_File__c = KvellText.shorten(fromFile, 255),
            Undoes__c = undoes
        );
    }

    private static Map<String, Object> entry(String o, Id id, String op, String label, Map<String, Object> before, Map<String, Object> after) {
        return new Map<String, Object>{ 'o' => o, 'id' => id, 'op' => op, 'name' => label, 'before' => before, 'after' => after };
    }

    // ---------- reading records ----------

    private static String objectOf(Map<String, Object> step) {
        String o = (String) step.get('o');
        if (!OBJECTS.contains(o)) throw new RefusalException('That change couldn\'t be made. Nothing was saved.');
        return o;
    }

    private static Id idOf(Map<String, Object> step) {
        try {
            return (Id) String.valueOf(step.get('id'));
        } catch (Exception e) {
            throw new RefusalException('That didn\'t go through. Please reload the page and try again.');
        }
    }

    private static Map<String, Schema.SObjectField> fieldsOf(String o) {
        return Schema.getGlobalDescribe().get(o).getDescribe().fields.getMap();
    }

    private static Schema.DescribeFieldResult describe(Map<String, Schema.SObjectField> fieldMap, String o, String field) {
        Schema.SObjectField f = fieldMap.get(field);
        if (f == null) throw new RefusalException('That change couldn\'t be made. Nothing was saved.');
        return f.getDescribe();
    }

    /** The fields a removed record keeps in the history, so undo can make it again. */
    private static List<String> storedFields(String o) {
        List<String> names = new List<String>();
        for (Schema.SObjectField f : fieldsOf(o).values()) {
            Schema.DescribeFieldResult d = f.getDescribe();
            if (d.isCreateable() && (d.isCustom() || d.getName() == 'Name')) names.add(d.getName());
        }
        names.sort();
        return names;
    }

    /** One record, held until the save ends, with who changed it last; refused when it is gone. */
    private static SObject locked(String o, Id id, List<String> names, String label, String nothing) {
        Set<String> fields = new Set<String>{ 'Id', 'LastModifiedDate', 'LastModifiedById', 'LastModifiedBy.FirstName', 'LastModifiedBy.Name' };
        fields.addAll(names);
        List<SObject> found = Database.queryWithBinds(
            'SELECT ' + String.join(new List<String>(fields), ', ') + ' FROM ' + o + ' WHERE Id = :id FOR UPDATE',
            new Map<String, Object>{ 'id' => id }, AccessLevel.USER_MODE
        );
        if (found.isEmpty()) throw new ChangedSinceException(label + ' was removed by someone else. ' + nothing);
        return found[0];
    }

    // ---------- words ----------

    /** "Jordan changed Infants 3 at 9:12 AM since you opened it. Nothing was saved." */
    /**
     * HIST-3: whether someone saved `record` after `seen` (KvellErase asks it too, HIST-25). Salesforce keeps when a record was saved to
     * the whole second (and `seen` is cut to it), so a save in the very second of the read counts as
     * after it, unless it was this admin's own: theirs was there to read, and counting it would refuse
     * the admin's next change to what they just saved.
     */
    public static Boolean savedSince(SObject record, Datetime seen) {
        Datetime saved = modifiedAt(record);
        return saved > seen || (saved == seen && modifiedBy(record) != UserInfo.getUserId());
    }

    /**
     * When `record` was last saved, and by whom. A teacher this change gave a number (DATA-66) was saved by it, but
     * what a read could see was how they were saved before, so that is what is compared with the read (M1).
     */
    private static Datetime modifiedAt(SObject record) {
        KvellIdNumbers.Stamp was = record.get('Id') == null ? null : KvellIdNumbers.stampOf((Id) record.get('Id'));
        return was != null ? was.savedAt : (Datetime) record.get('LastModifiedDate');
    }

    private static Id modifiedBy(SObject record) {
        KvellIdNumbers.Stamp was = record.get('Id') == null ? null : KvellIdNumbers.stampOf((Id) record.get('Id'));
        return was != null ? was.savedBy : (Id) record.get('LastModifiedById');
    }

    public static String changedText(SObject record, String label, String nothing) {
        String tail = nothing == 'Nothing was undone.' ? ' after your change. ' : ' since you opened it. ';
        return who(record) + ' changed ' + label + ' ' + when(modifiedAt(record)) + tail + nothing;
    }

    private static String who(SObject record) {
        if (modifiedBy(record) == UserInfo.getUserId()) return 'You';
        KvellIdNumbers.Stamp was = record.get('Id') == null ? null : KvellIdNumbers.stampOf((Id) record.get('Id'));
        SObject editor = was != null ? was.editor : record.getSObject('LastModifiedBy');
        if (editor == null) return 'Someone';
        String first = (String) editor.get('FirstName');
        return String.isBlank(first) ? (String) editor.get('Name') : first;
    }

    /** "at 9:12 AM" today on the center's clock, otherwise "on Tue, Dec 8 at 9:12 AM". */
    @TestVisible
    private static String when(Datetime at) {
        String zone = centerTimeZone();
        String day = at.format('yyyy-MM-dd', zone);
        String clock = at.format('h:mm a', zone);
        return day == Datetime.now().format('yyyy-MM-dd', zone) ? 'at ' + clock : 'on ' + at.format('EEE, MMM d', zone) + ' at ' + clock;
    }

    private static String centerTimeZone() {
        List<Kvell_Center__c> all = KvellLocations.all();
        return KvellLocations.zoneOf(here == null ? KvellLocations.only(all) : KvellLocations.named(all, here));
    }

    private static String word(String key, String fallback) {
        return KvellAnswers.word(key, fallback);
    }

    private static String aWord(String key, String fallback) {
        return KvellAnswers.aWord(key, fallback);
    }

    private static String teacherGone() {
        return 'That ' + word('teacher', 'teacher') + ' is no longer available.';
    }

    private static String name(Map<String, Object> step, String fallback) {
        String given = (String) step.get('name');
        return String.isBlank(given) ? fallback : given;
    }

    private static String lowerFirst(String s) {
        return String.isBlank(s) ? 'a change' : s.left(1).toLowerCase() + s.substring(1);
    }

    /** "10:45 AM to 11:15 AM". */
    @TestVisible
    private static String spoken(Time startAt, Time endAt) {
        return clock(startAt) + ' to ' + clock(endAt);
    }

    private static String clock(Time t) {
        if (t == null) return '';
        Integer h = t.hour();
        String suffix = h < 12 ? 'AM' : 'PM';
        Integer twelve = Math.mod(h, 12) == 0 ? 12 : Math.mod(h, 12);
        return twelve + ':' + String.valueOf(t.minute()).leftPad(2, '0') + ' ' + suffix;
    }

    // ---------- values ----------

    private static Object resolve(Object value, Map<String, Id> made) {
        if (value instanceof String && ((String) value).startsWith('@')) {
            String ref = ((String) value).substring(1);
            if (!made.containsKey(ref)) throw new RefusalException('That didn\'t go through. Please reload the page and try again.');
            return made.get(ref);
        }
        return value;
    }

    /** A value from a screen (JSON) as the field's own type. */
    @TestVisible
    private static Object typed(Schema.DescribeFieldResult f, Object value) {
        if (value == null || (value instanceof String && String.isBlank((String) value) && f.getType() != Schema.DisplayType.STRING
            && f.getType() != Schema.DisplayType.TEXTAREA)) return null;
        String text = String.valueOf(value);
        try {
            switch on f.getType() {
                when DATE {
                    return Date.valueOf(text);
                }
                when TIME {
                    return wallClock(text);
                }
                when DATETIME {
                    return (Datetime) JSON.deserialize('"' + text + '"', Datetime.class);
                }
                when BOOLEAN {
                    // DATA-47: true or false only; Boolean.valueOf would keep any other word as false.
                    if (value instanceof Boolean) return value;
                    if (!text.equals('true') && !text.equals('false')) throw new TypeException('not a yes or no');
                    return Boolean.valueOf(text);
                }
                when DOUBLE, CURRENCY, PERCENT {
                    // DATA-47: a whole-number field takes no decimals, refused rather than kept as Salesforce would.
                    Decimal d = Decimal.valueOf(text);
                    if (f.getScale() == 0 && d != d.round(System.RoundingMode.DOWN)) throw new TypeException('not a whole number');
                    return d;
                }
                when INTEGER {
                    return Integer.valueOf(text);
                }
                when else {
                    return text;
                }
            }
        } catch (RefusalException e) {
            throw e;
        } catch (Exception e) {
            throw new RefusalException('"' + text + '" doesn\'t work for ' + f.getLabel() + '.');
        }
    }

    /**
     * Every time the door takes, a cover's or a field's, read one way: hours and minutes on a 24-hour
     * clock ("09:30", 00:00 to 23:59), which may carry Salesforce's zero seconds ("09:30:00.000Z", as
     * the history keeps it). Anything else is refused in plain words (ACT-7).
     */
    @TestVisible
    private static Time wallClock(String value) {
        if (value == null || !Pattern.matches('([01]\\d|2[0-3]):[0-5]\\d(:00(\\.0{1,3})?Z?)?', value)) {
            throw new RefusalException('"' + value + '" isn\'t a time. Use hours and minutes, like 09:30.');
        }
        return Time.newInstance(Integer.valueOf(value.left(2)), Integer.valueOf(value.substring(3, 5)), 0, 0);
    }

    /** A field's value as plain data for the history: a date as 2026-12-08, a time as 10:45:00.000Z. */
    @TestVisible
    private static Object plain(Object value) {
        if (value instanceof Date) return String.valueOf((Date) value);
        if (value instanceof Time) {
            Time t = (Time) value;
            return String.valueOf(t.hour()).leftPad(2, '0') + ':' + String.valueOf(t.minute()).leftPad(2, '0') + ':00.000Z';
        }
        if (value instanceof Datetime) return ((Datetime) value).formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'');
        return value;
    }
}
