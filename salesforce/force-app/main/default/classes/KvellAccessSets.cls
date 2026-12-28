/**
 * The second save of a removal (docs/engineering/access-salesforce.md, "Removing someone"): takes Kvell's own two permission sets
 * from someone People and access has removed. Salesforce won't save that together with Kvell's own records, so it is a job of its
 * own. By then they are refused everything already. It holds to this:
 * - it takes only Kvell's own two (KvellAccess.ADMIN_SET and OVERSEER_SET), each only where it was given by itself: one that comes through a permission set
 *   group is left, and People and access names it;
 * - only from a sign-in that is still removed as this runs, read under the access lock, which is held until the sets are gone: so
 *   letting them back in at that moment can't be crossed;
 * - whatever it doesn't get done, someone else changing access among it, is named on People and access, with a way to try again.
 * It is started for named sign-ins only and never on a schedule: whoever is coming back is given Kvell Admin first, while still removed.
 * Once a center is moved over it also takes the old permission from its holders (docs/engineering/access-move.md, "The switch"), as a step of the move.
 */
public without sharing class KvellAccessSets implements Queueable {
    private final Set<Id> signIns;

    @TestVisible
    private KvellAccessSets(Set<Id> signIns) {
        this.signIns = signIns;
    }

    /** Starts it for these sign-ins, once the refusal is saved. Nothing fails when Salesforce takes no more jobs just now: the sets are named until they go. */
    public static void take(Set<Id> signIns) {
        if (!KvellAccessStore.movedOver() || signIns.isEmpty()) return;
        try {
            System.enqueueJob(new KvellAccessSets(signIns));
        } catch (AsyncException e) {
            System.debug(LoggingLevel.WARN, 'Kvell\'s permission sets were not taken now: ' + e.getMessage());
        }
    }

    /**
     * For the move's own step alone (KvellMoveStep), a save with none of Kvell's records in it: takes the old permission from everyone who holds
     * it by itself, since Salesforce goes on showing its holder every location. Two are left, and named: one that comes through a group, and one
     * whose holder opens a department no share of their own shows them yet, as when the tidying had to leave it as it was. Without the old
     * permission Salesforce would hide that department from them, and so would Kvell; going on with the move takes it once the share is there.
     */
    public static void takeOldPermission() {
        if (!KvellAccessStore.movedOver()) return;
        String old = KvellAccess.OVERSEER_SET;
        List<PermissionSetAssignment> held = [SELECT Id, AssigneeId FROM PermissionSetAssignment WHERE PermissionSet.Name = :old AND PermissionSetGroupId = null WITH SYSTEM_MODE];
        Set<Id> holders = new Set<Id>();
        for (PermissionSetAssignment a : held) holders.add(a.AssigneeId);
        Set<Id> waiting = KvellAccessShares.notShown(holders);
        List<PermissionSetAssignment> given = new List<PermissionSetAssignment>();
        for (PermissionSetAssignment a : held) if (!waiting.contains(a.AssigneeId)) given.add(a);
        for (Database.DeleteResult result : Database.delete(given, false, AccessLevel.SYSTEM_MODE)) {
            if (!result.isSuccess()) System.debug(LoggingLevel.WARN, 'The old permission was not taken: ' + result.getErrors());
        }
    }

    /** Everyone who holds the old permission still, off or not, by id: { What: oldPermission, User }, with the `Group` it comes through, by name, when it does. */
    public static List<Object> oldPermissionLeft() {
        String old = KvellAccess.OVERSEER_SET;
        Map<Id, String> groups = new Map<Id, String>();
        for (PermissionSetGroupComponent c : [
            SELECT PermissionSetGroupId, PermissionSetGroup.MasterLabel FROM PermissionSetGroupComponent WHERE PermissionSet.Name = :old WITH SYSTEM_MODE
        ]) groups.put(c.PermissionSetGroupId, c.PermissionSetGroup.MasterLabel);
        Set<Id> through = groups.keySet();
        List<Object> found = new List<Object>();
        for (PermissionSetAssignment a : [
            SELECT AssigneeId, PermissionSetGroupId FROM PermissionSetAssignment
            WHERE (PermissionSet.Name = :old AND PermissionSetGroupId = null) OR PermissionSetGroupId IN :through WITH SYSTEM_MODE ORDER BY AssigneeId, Id
        ]) {
            Map<String, Object> one = new Map<String, Object>{ 'What' => 'oldPermission', 'User' => (String) a.AssigneeId };
            if (a.PermissionSetGroupId != null) one.put('Group', groups.get(a.PermissionSetGroupId));
            found.add(one);
        }
        return found;
    }

    public void execute(QueueableContext context) {
        if (!KvellAccessStore.movedOver()) return;
        Set<String> removed;
        try {
            removed = KvellAccessNow.removed(KvellAccessStore.lock());
        } catch (KvellAccessStore.BusyException e) {
            return;
        } catch (KvellAccessStore.UnreadableException e) {
            return; // nobody can say who is removed
        }
        Set<Id> still = new Set<Id>();
        for (Id signIn : signIns) {
            if (removed.contains((String) signIn)) still.add(signIn);
        }
        Set<String> kvells = new Set<String>{ KvellAccess.ADMIN_SET, KvellAccess.OVERSEER_SET };
        List<PermissionSetAssignment> given = [
            SELECT Id FROM PermissionSetAssignment
            WHERE AssigneeId IN :still AND PermissionSet.Name IN :kvells AND PermissionSetGroupId = null WITH SYSTEM_MODE
        ];
        for (Database.DeleteResult result : Database.delete(given, false, AccessLevel.SYSTEM_MODE)) {
            if (!result.isSuccess()) System.debug(LoggingLevel.WARN, 'One of Kvell\'s permission sets was not taken: ' + result.getErrors());
        }
    }
}
