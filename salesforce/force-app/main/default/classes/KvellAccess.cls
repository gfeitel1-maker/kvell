/**
 * Who may open a location (D119, D126; docs/protocol/access.md, ACCESS-42 to ACCESS-47). Salesforce
 * itself keeps the wall: Kvell_Center__c is private and everything else belongs to one. A location is
 * every Kvell admin's while Only_People_Chosen__c is unticked (shared with everyone inside the org, by the
 * trigger: a sharing rule can't be relied on in an unmanaged package); ticked, it is its owner's, a Kvell
 * Overseer's, and the people's chosen here. Each share has Kvell's own sharing reason, which Salesforce
 * keeps when the owner changes.
 *
 * Without sharing, because sharing is what it reads and writes: so it checks for itself, first, that
 * whoever asks may open the location, and that whoever changes anything is an overseer. It never says
 * anything of a location the person can't open, nor, to anyone but an overseer, who else could be chosen.
 * Changes come only through Kvell's door (KvellDoor), which keeps the history.
 *
 * In a center moved over to People and access (none is yet) the access question decides instead (docs/engineering/access-salesforce.md).
 */
public without sharing class KvellAccess {
    public static final String ADMIN_SET = 'Kvell_Admin';
    private static final String OVERSEER_SET = 'Kvell_Overseer';
    /** What asking who can open a location, or changing it, is told in a center moved over, whoever asks and whatever the location. */
    public static final String IN_PEOPLE = 'That\'s in People and access now.';
    private static final String REASON = Schema.Kvell_Center__Share.RowCause.Chosen__c;
    private static final String EVERYONE = Schema.Kvell_Center__Share.RowCause.Every_Kvell_Admin__c;
    /** The most people listed: each costs a query, and Salesforce allows 100. */
    @TestVisible
    private static Integer most = 80;

    /** The signed-in person looks after every location (the Kvell Overseer permission set). */
    public static Boolean isOverseer() {
        return FeatureManagement.checkPermission('Kvell_Overseer');
    }

    /** ACCESS-52: who is offered Erase; moved over, a super admin. The location must be one they open too, which this doesn't ask. */
    public static Boolean canErase() {
        return KvellAccessStore.movedOver() ? KvellAccessStore.may(new Map<String, Object>{ 'do' => 'erase' }) == 'yes' : isOverseer();
    }

    /**
     * Who can open this location: { location, everyone, canChange, more, people: [{ id, name, opens,
     * how }] }, `how` being 'overseer', 'owner', 'chosen', 'gone' (chosen, but not a Kvell admin any more) or
     * 'other' (Salesforce's own settings), by name. `everyone` and `opens` are what Salesforce has now, never
     * taken from the box alone. An overseer sees every Kvell admin, to choose among, and everyone chosen;
     * anyone else only the Kvell admins who can open it.
     * Refused, in the words used for one that isn't there, to someone who can't open it.
     */
    @AuraEnabled
    public static Map<String, Object> whoCanOpen(String locationId) {
        if (KvellAccessStore.movedOver()) throw KvellAnswers.refusal(IN_PEOPLE);
        Boolean mayChange = isOverseer();
        Kvell_Center__c found = KvellLocations.named(KvellLocations.all(), locationId);
        if (found == null) {
            throw KvellAnswers.refusal('That ' + KvellAnswers.word('location', 'location') + ' isn\'t available. Please reload the page.');
        }
        Kvell_Center__c here = [SELECT Id, OwnerId, Only_People_Chosen__c FROM Kvell_Center__c WHERE Id = :found.Id WITH SYSTEM_MODE];
        Set<Id> overseers = holders(OVERSEER_SET);
        Set<Id> chosen = new Set<Id>();
        Boolean shared = false;
        for (Kvell_Center__Share s : [SELECT UserOrGroupId, RowCause FROM Kvell_Center__Share WHERE ParentId = :here.Id AND RowCause IN (:REASON, :EVERYONE) WITH SYSTEM_MODE]) {
            if (s.RowCause == EVERYONE) shared = true;
            else chosen.add(s.UserOrGroupId);
        }
        Boolean everyone = shared && !here.Only_People_Chosen__c;
        Set<Id> admins = holders(ADMIN_SET);
        List<User> all = [SELECT Id, Name FROM User WHERE (Id IN :admins AND IsActive = true) OR Id IN :chosen WITH SYSTEM_MODE ORDER BY Name, Id LIMIT :most + 1];
        Boolean more = all.size() > most;
        if (more) all.remove(most);
        List<Map<String, Object>> people = new List<Map<String, Object>>();
        for (User u : all) {
            Boolean gone = !admins.contains(u.Id);
            Boolean opens = !gone && canOpen(u.Id, here.Id);
            if (!opens && !mayChange) continue;
            people.add(new Map<String, Object>{
                'id' => u.Id, 'name' => u.Name, 'opens' => opens,
                'how' => gone ? 'gone' : overseers.contains(u.Id) ? 'overseer' : u.Id == here.OwnerId ? 'owner' : chosen.contains(u.Id) ? 'chosen' : opens && !everyone ? 'other' : null
            });
        }
        return new Map<String, Object>{ 'location' => here.Id, 'everyone' => everyone, 'canChange' => mayChange, 'more' => more, 'people' => people };
    }

    /**
     * ACCESS-43: one change, for the door, at a location it has found the person can open: `everyone`
     * (every Kvell admin, or only the people chosen), `add` (a person chosen) or `remove` (no longer; the
     * owner put out hands it to the overseer doing so, since Salesforce always lets an owner in).
     * Answers what it was and what it is now, for the history. Refused, whoever asks, in a center moved over.
     */
    public static Map<String, Object> change(Id location, Map<String, Object> step) {
        if (KvellAccessStore.movedOver()) throw new KvellDoor.RefusalException(IN_PEOPLE + ' Nothing was saved.');
        if (!isOverseer()) {
            throw new KvellDoor.RefusalException('Only a Kvell overseer can change who can open this ' + KvellAnswers.word('location', 'location') + '. Nothing was saved.');
        }
        Map<String, Object> before = new Map<String, Object>();
        Map<String, Object> after = new Map<String, Object>();
        if (step.get('everyone') instanceof Boolean) {
            Kvell_Center__c here = [SELECT Id, Only_People_Chosen__c FROM Kvell_Center__c WHERE Id = :location WITH SYSTEM_MODE];
            before.put('everyone', !here.Only_People_Chosen__c);
            after.put('everyone', step.get('everyone'));
            Database.update(new Kvell_Center__c(Id = location, Only_People_Chosen__c = !(Boolean) step.get('everyone')), AccessLevel.SYSTEM_MODE);
        } else if (step.get('add') != null) {
            Id person = personOf(step.get('add'));
            if (person == null || !holders(ADMIN_SET).contains(person) || [SELECT COUNT() FROM User WHERE Id = :person AND IsActive = true WITH SYSTEM_MODE] == 0) {
                throw new KvellDoor.RefusalException('That person isn\'t a Kvell admin. Nothing was saved.');
            }
            Database.insert(new Kvell_Center__Share(ParentId = location, UserOrGroupId = person, AccessLevel = 'Edit', RowCause = REASON), AccessLevel.SYSTEM_MODE);
            after.put('added', person);
        } else if (step.get('remove') != null) {
            Id person = personOf(step.get('remove'));
            Kvell_Center__c here = [SELECT OwnerId FROM Kvell_Center__c WHERE Id = :location WITH SYSTEM_MODE];
            if (person == here.OwnerId) {
                before.put('owner', person);
                after.put('owner', UserInfo.getUserId());
                Database.update(new Kvell_Center__c(Id = location, OwnerId = UserInfo.getUserId()), AccessLevel.SYSTEM_MODE);
            }
            Database.delete([SELECT Id FROM Kvell_Center__Share WHERE ParentId = :location AND UserOrGroupId = :person AND RowCause = :REASON WITH SYSTEM_MODE], AccessLevel.SYSTEM_MODE);
            after.put('removed', person);
        } else {
            throw new KvellDoor.RefusalException('That change couldn\'t be made. Nothing was saved.');
        }
        return new Map<String, Object>{ 'before' => before, 'after' => after };
    }

    /**
     * ACCESS-44: each of these locations shared with everyone inside the org unless it is kept to the
     * people chosen, then not (the trigger, as each is saved). A share Salesforce refuses stops the
     * save: a location nobody but its owner could open would otherwise look open.
     */
    public static void share(List<Kvell_Center__c> locations) {
        Map<Id, Kvell_Center__Share> there = new Map<Id, Kvell_Center__Share>();
        for (Kvell_Center__Share s : [SELECT Id, ParentId FROM Kvell_Center__Share WHERE ParentId IN :locations AND RowCause = :EVERYONE WITH SYSTEM_MODE]) there.put(s.ParentId, s);
        List<Kvell_Center__Share> coming = new List<Kvell_Center__Share>();
        List<Kvell_Center__Share> going = new List<Kvell_Center__Share>();
        for (Kvell_Center__c c : locations) {
            if (c.Only_People_Chosen__c && there.containsKey(c.Id)) going.add(there.get(c.Id));
            if (!c.Only_People_Chosen__c && !there.containsKey(c.Id)) coming.add(new Kvell_Center__Share(ParentId = c.Id, AccessLevel = 'Edit', RowCause = EVERYONE));
        }
        if (!coming.isEmpty()) {
            Id inside = [SELECT Id FROM Group WHERE Type = 'Organization' WITH SYSTEM_MODE].Id; // All Internal Users
            for (Kvell_Center__Share s : coming) s.UserOrGroupId = inside;
            Database.insert(coming, AccessLevel.SYSTEM_MODE);
        }
        if (!going.isEmpty()) Database.delete(going, AccessLevel.SYSTEM_MODE);
    }

    /** Text as a person's Id, or null: anything else never reaches a share. */
    private static Id personOf(Object value) {
        try {
            Id id = Id.valueOf(String.valueOf(value));
            return id.getSObjectType() == User.SObjectType ? id : null;
        } catch (Exception e) {
            return null;
        }
    }

    /** The active people holding a permission set, on its own or in a permission set group. */
    public static Set<Id> holders(String setName) {
        Set<Id> people = new Set<Id>();
        for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSet.Name = :setName AND Assignee.IsActive = true WITH SYSTEM_MODE]) people.add(a.AssigneeId);
        for (PermissionSetAssignment a : [
            SELECT AssigneeId FROM PermissionSetAssignment
            WHERE PermissionSetGroupId IN (SELECT PermissionSetGroupId FROM PermissionSetGroupComponent WHERE PermissionSet.Name = :setName)
            AND Assignee.IsActive = true WITH SYSTEM_MODE
        ]) people.add(a.AssigneeId);
        return people;
    }

    /** Whether this one person is one of them, whoever asks: a query, and one more unless they hold it on its own. */
    public static Boolean isHolder(String setName, Id person) {
        return ![SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :person AND PermissionSet.Name = :setName AND Assignee.IsActive = true WITH SYSTEM_MODE LIMIT 1].isEmpty()
            || ![
                SELECT Id FROM PermissionSetAssignment
                WHERE AssigneeId = :person AND PermissionSetGroupId IN (SELECT PermissionSetGroupId FROM PermissionSetGroupComponent WHERE PermissionSet.Name = :setName)
                AND Assignee.IsActive = true WITH SYSTEM_MODE LIMIT 1
            ].isEmpty();
    }

    /** Those of them whose email address this is (compared without case), whoever asks: for code alone, never a screen. */
    public static Set<Id> holders(String setName, String email) {
        Set<Id> people = holders(setName);
        return new Map<Id, User>([SELECT Id FROM User WHERE Id IN :people AND Email = :email WITH SYSTEM_MODE]).keySet();
    }

    /** Every holder by their email address (lower case), whoever asks: for code alone, never a screen. One read for many addresses. */
    public static Map<String, Set<Id>> holdersByEmail(String setName) {
        Map<String, Set<Id>> byEmail = new Map<String, Set<Id>>();
        Set<Id> people = holders(setName);
        for (User u : [SELECT Id, Email FROM User WHERE Id IN :people WITH SYSTEM_MODE]) {
            if (String.isBlank(u.Email)) continue;
            String key = u.Email.trim().toLowerCase();
            if (!byEmail.containsKey(key)) byEmail.put(key, new Set<Id>());
            byEmail.get(key).add(u.Id);
        }
        return byEmail;
    }

    /** What Salesforce itself says, whatever the reason (a share made in Salesforce, a role, a wider permission). */
    private static Boolean canOpen(Id person, Id location) {
        List<UserRecordAccess> found = [SELECT RecordId, HasReadAccess FROM UserRecordAccess WHERE UserId = :person AND RecordId = :location WITH SYSTEM_MODE];
        return !found.isEmpty() && found[0].HasReadAccess;
    }
}
