/**
 * What Salesforce itself lets people see or keeps giving them, whatever Kvell refuses (docs/engineering/access-salesforce.md, "Who
 * still sees a department in Salesforce" and "Removing someone"), looked up as it is asked and never remembered. For whoever is
 * signed in, without sharing: KvellPeople asks it for a super admin alone, once it has asked who they are, and KvellAccessJob for
 * nobody. It reads who holds what, and changes nothing.
 */
public without sharing class KvellAccessInSalesforce {
    /** The most people named as seeing everything; how many there are is always said. */
    @TestVisible
    private static Integer mostNamed = 500;

    /** The permission sets, a profile's own among them, that let someone read locations. */
    public static Set<Id> setsReading() {
        Set<Id> found = new Set<Id>();
        for (ObjectPermissions p : [SELECT ParentId FROM ObjectPermissions WHERE SobjectType = 'Kvell_Center__c' AND PermissionsRead = true WITH SYSTEM_MODE]) found.add(p.ParentId);
        return found;
    }

    /** Those that let someone see every location, whoever it is shared with: View All or Modify All on it, or on all data. */
    public static Set<Id> setsSeeingAll() {
        Set<Id> found = new Set<Id>();
        for (ObjectPermissions p : [
            SELECT ParentId FROM ObjectPermissions
            WHERE SobjectType = 'Kvell_Center__c' AND (PermissionsViewAllRecords = true OR PermissionsModifyAllRecords = true) WITH SYSTEM_MODE
        ]) found.add(p.ParentId);
        for (PermissionSet s : [SELECT Id FROM PermissionSet WHERE PermissionsViewAllData = true OR PermissionsModifyAllData = true WITH SYSTEM_MODE]) found.add(s.Id);
        return found;
    }

    /** The active people holding any of these permission sets, a profile's own among them, directly or through a group. */
    public static Set<Id> holding(Set<Id> sets) {
        Set<Id> found = new Set<Id>();
        for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSetId IN :sets AND Assignee.IsActive = true WITH SYSTEM_MODE]) found.add(a.AssigneeId);
        for (PermissionSetAssignment a : [
            SELECT AssigneeId FROM PermissionSetAssignment
            WHERE PermissionSetGroupId IN (SELECT PermissionSetGroupId FROM PermissionSetGroupComponent WHERE PermissionSetId IN :sets)
            AND Assignee.IsActive = true WITH SYSTEM_MODE
        ]) found.add(a.AssigneeId);
        return found;
    }

    /** Who sees every location in Salesforce's own pages: { count, people: [{ id, name }] }, by name, 500 of them at most. Those in `nameless`, whose names were taken out, come last, with none. */
    public static Map<String, Object> seesAll(Set<String> nameless) {
        List<User> all = KvellAccessNow.named(holding(setsSeeingAll()));
        List<Object> people = new List<Object>();
        List<Object> last = new List<Object>();
        for (User u : all) {
            if (nameless.contains((String) u.Id)) last.add(new Map<String, Object>{ 'id' => u.Id, 'name' => null });
            else if (people.size() < mostNamed) people.add(new Map<String, Object>{ 'id' => u.Id, 'name' => u.Name });
        }
        for (Object one : last) if (people.size() < mostNamed) people.add(one);
        return new Map<String, Object>{ 'count' => all.size(), 'people' => people };
    }

    /**
     * What is left in Salesforce of these people, who are removed in Kvell, by id; one with nothing left isn't there:
     * { sets: they hold Kvell's own permission set by itself; shares: a share Kvell can delete names them, or they own a location;
     *   group: Kvell's comes through a group; reads: the names of any other permission set or profile that lets them read locations;
     *   on: their account is active }.
     */
    public static Map<String, Object> left(Set<Id> people) {
        Map<String, Object> found = new Map<String, Object>();
        if (people.isEmpty()) return found;
        Set<Id> reading = setsReading();
        reading.addAll(setsSeeingAll());
        Set<String> kvells = new Set<String>{ KvellAccess.ADMIN_SET, KvellAccess.OVERSEER_SET };

        // What each group brings: whether Kvell's own, and any other that reads.
        Set<Id> groupsOfKvells = new Set<Id>();
        Map<Id, Set<String>> readsOfGroup = new Map<Id, Set<String>>();
        for (PermissionSetGroupComponent c : [
            SELECT PermissionSetGroupId, PermissionSet.Name, PermissionSet.Label FROM PermissionSetGroupComponent
            WHERE PermissionSetId IN :reading OR PermissionSet.Name IN :kvells WITH SYSTEM_MODE
        ]) {
            if (kvells.contains(c.PermissionSet.Name)) {
                groupsOfKvells.add(c.PermissionSetGroupId);
                continue;
            }
            if (!readsOfGroup.containsKey(c.PermissionSetGroupId)) readsOfGroup.put(c.PermissionSetGroupId, new Set<String>());
            readsOfGroup.get(c.PermissionSetGroupId).add(c.PermissionSet.Label);
        }

        Set<Id> withSets = new Set<Id>();
        Set<Id> withGroups = new Set<Id>();
        Map<Id, Set<String>> reads = new Map<Id, Set<String>>();
        for (Id person : people) reads.put(person, new Set<String>());
        for (PermissionSetAssignment a : [
            SELECT AssigneeId, PermissionSetId, PermissionSetGroupId, PermissionSet.Name, PermissionSet.Label, PermissionSet.IsOwnedByProfile, PermissionSet.Profile.Name
            FROM PermissionSetAssignment WHERE AssigneeId IN :people WITH SYSTEM_MODE
        ]) {
            if (a.PermissionSetGroupId != null) {
                if (groupsOfKvells.contains(a.PermissionSetGroupId)) withGroups.add(a.AssigneeId);
                if (readsOfGroup.containsKey(a.PermissionSetGroupId)) reads.get(a.AssigneeId).addAll(readsOfGroup.get(a.PermissionSetGroupId));
            } else if (kvells.contains(a.PermissionSet.Name)) {
                withSets.add(a.AssigneeId);
            } else if (reading.contains(a.PermissionSetId)) {
                reads.get(a.AssigneeId).add(a.PermissionSet.IsOwnedByProfile ? a.PermissionSet.Profile.Name : a.PermissionSet.Label);
            }
        }
        Set<Id> withShares = KvellAccessShares.stillNamed(people);
        withShares.addAll(KvellAccessDepartments.owners(people));
        Set<Id> active = new Map<Id, User>([SELECT Id FROM User WHERE Id IN :people AND IsActive = true WITH SYSTEM_MODE]).keySet();

        for (Id person : people) {
            List<String> names = new List<String>(reads.get(person));
            names.sort();
            Map<String, Object> theirs = new Map<String, Object>{
                'sets' => withSets.contains(person), 'shares' => withShares.contains(person), 'group' => withGroups.contains(person), 'reads' => names, 'on' => active.contains(person)
            };
            if (theirs.get('sets') == true || theirs.get('shares') == true || theirs.get('group') == true || !names.isEmpty() || theirs.get('on') == true) found.put((String) person, theirs);
        }
        return found;
    }
}
