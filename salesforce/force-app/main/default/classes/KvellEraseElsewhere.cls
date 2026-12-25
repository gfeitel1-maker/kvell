/**
 * Erasing a person's details in a department the super admin may not open (docs/engineering/access-door.md, "Erasing a person"), in a
 * center moved over to People and access. Salesforce shows them nothing there, so this class finds the person, makes the checks
 * and writes the history's line in system mode; KvellErase.carryOut does everything else, as in a department they open.
 *
 * It asks who may first, before it reads anything, and tells nothing of the department: `find` answers only that one person, or
 * none, or several, have a whole name, and every reason they can't be erased yet is one sentence (NOT_YET), since each would say
 * something of its schedule. The name typed is looked at before whether the person changed: answered otherwise, any id would tell
 * whether it is someone there, and when they last changed. It answers as core/door/memoryDoor.js does.
 */
public without sharing class KvellEraseElsewhere {
    @TestVisible
    private static final String ONLY = 'Only a super admin can erase a person\'s details.';
    @TestVisible
    private static final String NOT_YET = 'This person can\'t be erased yet. Their department has to make them inactive and clear what is still planned. ' + KvellErase.NOTHING;
    @TestVisible
    private static final String CHANGED = 'Something about this person changed since you looked. Please find them again. ' + KvellErase.NOTHING;

    /** In place of KvellErase.TOO_MUCH, which would tell how much history the department has. Salesforce's limits alone refuse so. */
    @TestVisible
    private static final String NOT_IN_ONE_GO = 'Kvell can\'t erase this person in one go. ' + KvellErase.NOTHING;

    /**
     * Whoever, not erased, has this whole name, compared as an erasure compares the typed one: { ok, now, found }, `found` being
     * 'none', 'several', 'otherNumber' (someone has the name, but nobody with this ID number too) or 'one', then with their `id` and
     * `name`. Without `idNumber` only the name counts. `now` is sent back as the erasure's `seen`.
     */
    public static Map<String, Object> find(String name, String idNumber) {
        if (!KvellAccessStore.movedOver() || !KvellAccess.canErase()) throw new KvellDoor.RefusalException(ONLY);
        Datetime now = Datetime.now();
        String given = KvellIdNumbers.tidy(idNumber);
        List<Kvell_Teacher__c> named = new List<Kvell_Teacher__c>();
        List<Kvell_Teacher__c> found = new List<Kvell_Teacher__c>();
        if (!KvellErase.sameName(name, '')) {
            // Every name that could be the same holds this piece; which is, is told here.
            String piece = KvellErase.likePieceOf(name);
            String pattern = piece == null ? '%' : '%' + piece + '%';
            for (Kvell_Teacher__c t : [
                SELECT Id, Name, Employee_Number__c, Center__c FROM Kvell_Teacher__c WHERE Erased__c = false AND Name LIKE :pattern WITH SYSTEM_MODE ORDER BY CreatedDate, Id
            ]) if (KvellErase.sameName(t.Name, name)) named.add(t);
            for (Kvell_Teacher__c t : eachOnce(named)) {
                String held = KvellIdNumbers.tidy(t.Employee_Number__c);
                if (given == null || (held != null && KvellIdNumbers.same(held, given))) found.add(t);
            }
        }
        Map<String, Object> answer = new Map<String, Object>{
            'ok' => true, 'now' => now, 'found' => named.isEmpty() ? 'none' : found.isEmpty() ? 'otherNumber' : found.size() == 1 ? 'one' : 'several'
        };
        if (found.size() == 1) {
            answer.put('id', found[0].Id);
            answer.put('name', found[0].Name);
        }
        return answer;
    }

    /**
     * These teachers, each person once: by a job in a department whoever is signed in opens, so nothing says there is another, or else by the
     * first. Who has several jobs is asked only where two have the name.
     */
    private static List<Kvell_Teacher__c> eachOnce(List<Kvell_Teacher__c> named) {
        KvellPersonJobs.forget();
        Boolean isAnyoneJoined = false;
        if (named.size() > 1) for (Kvell_Teacher__c t : named) if (KvellPersonJobs.isJoined(t.Id)) isAnyoneJoined = true;
        if (!isAnyoneJoined) return named;
        Set<Id> open = new Map<Id, Kvell_Center__c>(KvellLocations.all()).keySet();
        List<Kvell_Teacher__c> opened = new List<Kvell_Teacher__c>();
        List<Kvell_Teacher__c> others = new List<Kvell_Teacher__c>();
        for (Kvell_Teacher__c t : named) {
            if (open.contains(t.Center__c)) opened.add(t);
            else others.add(t);
        }
        opened.addAll(others);
        List<Kvell_Teacher__c> once = new List<Kvell_Teacher__c>();
        Set<Id> met = new Set<Id>();
        for (Kvell_Teacher__c t : opened) {
            if (met.contains(t.Id)) continue;
            once.add(t);
            met.addAll(KvellPersonJobs.sameAs(t.Id));
        }
        return once;
    }

    /**
     * For KvellDoor alone, inside its savepoint and under the access lock: the person `change.erase` names, erased at their own
     * location, when they are inactive with nothing planned from today on, unchanged since `seen`, and named whole in `change.name`.
     */
    public static Map<String, Object> erase(Map<String, Object> change, Datetime seen) {
        KvellErase.mustBeAllowed();
        Id personId = KvellLocations.idOf(change.get('erase'));
        if (personId == null || personId.getSObjectType() != Kvell_Teacher__c.SObjectType) throw new KvellDoor.RefusalException(NOT_YET);
        // Locked first, as KvellErase does; one still held once Salesforce stops waiting is said by the door in Kvell's words.
        List<Kvell_Teacher__c> found = [
            SELECT Id, Name, Email__c, Mobile__c, Employee_Number__c, Active__c, Inactive_From__c, Erased__c, Center__c, Center__r.Time_Zone__c,
                LastModifiedDate, LastModifiedById
            FROM Kvell_Teacher__c WHERE Id = :personId WITH SYSTEM_MODE FOR UPDATE
        ];
        if (found.isEmpty() || found[0].Erased__c) throw new KvellDoor.RefusalException(NOT_YET);
        Kvell_Teacher__c t = found[0];
        if (!(change.get('name') instanceof String) || !KvellErase.sameName((String) change.get('name'), t.Name)) throw new KvellDoor.RefusalException(NOT_YET);
        if (KvellDoor.savedSince(t, seen)) throw new KvellDoor.ChangedSinceException(CHANGED);
        Date today = Date.valueOf(Datetime.now().format('yyyy-MM-dd', KvellLocations.zoneOf(t.Center__r)));
        if (t.Active__c && !(t.Inactive_From__c != null && t.Inactive_From__c <= today)) throw new KvellDoor.RefusalException(NOT_YET);
        nothingPlanned(t.Id, today);
        if (KvellPersonJobs.isJoined(t.Id)) throw new KvellDoor.RefusalException(NOT_YET); // DATA-73
        try {
            return KvellErase.carryOut(t.Center__c, t, today, true);
        } catch (KvellDoor.RefusalException e) {
            if (e.getMessage() != KvellErase.TOO_MUCH) throw e;
            throw new KvellDoor.RefusalException(NOT_IN_ONE_GO);
        }
    }

    /** Refused when anything is planned for the person from today on: what KvellErase looks for, without saying what. */
    public static void nothingPlanned(Id personId, Date today) {
        Kvell_Teacher__c p = [
            SELECT Id,
                (SELECT Id FROM Covers__r WHERE Date__c >= :today),
                (SELECT Id FROM Stand_Ins__r WHERE Date__c >= :today),
                (SELECT Id FROM Usual_Blocks__r WHERE Effective_Until__c = null OR Effective_Until__c >= :today),
                (SELECT Id FROM Requests__r WHERE Status__c = 'New'),
                (SELECT Id FROM Meetings__r WHERE Effective_Until__c = null OR Effective_Until__c >= :today),
                (SELECT Id FROM Day_Changes__r WHERE Date__c >= :today)
            FROM Kvell_Teacher__c WHERE Id = :personId WITH SYSTEM_MODE
        ];
        // Looped over, since a kind may have more than the first batch Salesforce gives.
        Boolean isPlanned = false;
        for (Kvell_Cover__c c : p.Covers__r) isPlanned = true;
        for (Kvell_Cover__c c : p.Stand_Ins__r) isPlanned = true;
        for (Kvell_Usual_Block__c b : p.Usual_Blocks__r) isPlanned = true;
        for (Kvell_Request__c r : p.Requests__r) isPlanned = true;
        for (Kvell_Meeting__c m : p.Meetings__r) isPlanned = true;
        for (Kvell_Day_Change__c d : p.Day_Changes__r) isPlanned = true;
        if (isPlanned) throw new KvellDoor.RefusalException(NOT_YET);
    }

    /** HIST-27: the history's line, as KvellDoor.log writes it, by whoever is signed in but past what they may write there. */
    public static Id log(Id location, List<Map<String, Object>> touched) {
        Kvell_Change__c entry = new Kvell_Change__c(
            Center__c = location, Label__c = KvellErase.LABEL, Area__c = 'Teachers', Action__c = 'Removed', Group__c = KvellErase.GROUP_ID, Records__c = JSON.serialize(touched)
        );
        insert as system entry;
        return entry.Id;
    }
}
