/**
 * The access records of a center moved over, as they stand at this moment (docs/engineering/access-salesforce.md, "Ids, day
 * and people"): the center's own day, who in them is turned off in Salesforce, and who there is to give access to. Whoever asks KvellMay asks it of `handedOver`,
 * so someone turned off opens nothing and never counts as a super admin; KvellAccessStore does for whoever is signed in.
 * It reads for whoever is signed in and decides nothing about who may: openTo gives KvellMay's own answer, and whoever
 * shows someone the names here must have asked it first.
 */
public without sharing class KvellAccessNow {
    /** The moment a test plays; it counts only while a test runs. */
    @TestVisible
    private static Datetime atInTest;

    /** Today at the center, "YYYY-MM-DD" in its records' `zone`; null when that isn't a zone Salesforce knows by that very name, so every answer is a no. */
    public static String day(Map<String, Object> center) {
        String zone = center == null ? null : KvellMay.idOf(center.get('zone'));
        // Apex reads a zone it doesn't know as GMT.
        if (zone == null || !zone.equals(TimeZone.getTimeZone(zone).getID())) return null;
        return moment().format('yyyy-MM-dd', zone);
    }

    /** Now, for the day and for what the access record says of when. */
    public static Datetime moment() {
        return Test.isRunningTest() && atInTest != null ? atInTest : Datetime.now();
    }

    /** That moment as the access record writes it. */
    public static String at() {
        return written(moment());
    }

    /** A moment as the access record writes one; null for none. */
    public static String written(Datetime moment) {
        return moment == null ? null : moment.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'');
    }

    /** 32 random hex characters that no access record has as its id or its person. */
    public static String newId(Map<String, Object> center) {
        Set<String> taken = new Set<String>();
        for (String name : KvellMayChange.LISTS_WITH_IDS) {
            for (Map<String, Object> one : KvellMay.records(center.get(name))) {
                taken.add(KvellMay.idOf(one.get('Id')));
                taken.add(KvellMay.idOf(one.get('Person')));
            }
        }
        String id;
        do {
            id = EncodingUtil.convertToHex(Crypto.generateAesKey(128));
        } while (taken.contains(id));
        return id;
    }

    /** Everyone Kvell lets sign in: the ids of the active, unfrozen Salesforce accounts holding Kvell Admin, on its own or through a group. Three queries. */
    public static Set<String> known() {
        Set<Id> admins = KvellAccess.holders(KvellAccess.ADMIN_SET);
        for (UserLogin account : [SELECT UserId FROM UserLogin WHERE UserId IN :admins AND IsFrozen = true WITH SYSTEM_MODE]) admins.remove(account.UserId);
        Set<String> found = new Set<String>();
        for (Id admin : admins) found.add((String) admin);
        return found;
    }

    /** The ids in `users` turned off: none of `known` has that very id (18 characters). Three queries, however many there are. */
    public static Set<String> off(Map<String, Object> center) {
        return center == null ? new Set<String>() : off(center, known());
    }

    /** The same, `known` being read already. */
    public static Set<String> off(Map<String, Object> center, Set<String> known) {
        Set<String> found = new Set<String>();
        if (center == null) return found;
        for (Map<String, Object> user : KvellMay.records(center.get('users'))) {
            String id = KvellMay.idOf(user.get('Id'));
            if (id != null && !known.contains(id)) found.add(id);
        }
        return found;
    }

    /** The same of one person, by their account's Id: two small queries, or three when a group gives them Kvell Admin. */
    public static Boolean isOff(Id person) {
        return !KvellAccess.isHolder(KvellAccess.ADMIN_SET, person)
            || ![SELECT Id FROM UserLogin WHERE UserId = :person AND IsFrozen = true WITH SYSTEM_MODE LIMIT 1].isEmpty();
    }

    /** These records with everyone in `off` as removed, for asking and never for saving. What is given stays as it was. */
    public static Map<String, Object> handedOver(Map<String, Object> center, Set<String> off) {
        return handedOver(center, off, null);
    }

    /** The same, but every sign-in of the person this id is one of stays as it is stored: whoever is being removed, or having their name taken out. */
    public static Map<String, Object> handedOver(Map<String, Object> center, Set<String> off, String about) {
        if (center == null || !(center.get('users') instanceof List<Object>)) return center;
        Map<String, Object> named = about == null ? null : KvellMay.heldOnce(KvellMay.records(center.get('users'))).get(about);
        String person = named == null ? null : KvellMay.idOf(named.get('Person'));
        List<Object> users = new List<Object>();
        for (Object entry : (List<Object>) center.get('users')) {
            if (entry instanceof Map<String, Object> && off.contains(KvellMay.idOf(((Map<String, Object>) entry).get('Id')))
                && (person == null || !person.equals(KvellMay.idOf(((Map<String, Object>) entry).get('Person'))))) {
                Map<String, Object> removed = ((Map<String, Object>) entry).clone();
                removed.put('Removed', true);
                users.add(removed);
            } else {
                users.add(entry);
            }
        }
        Map<String, Object> handed = center.clone();
        handed.put('users', users);
        return handed;
    }

    /**
     * Gives each user in `after`, made from records handed over, the `Removed` it is `stored` with where handing over had set it, and
     * nothing else, before it is saved. `stored` are the users as they were read: those handed over as they are stay the very same
     * entries, and whoever the change added comes after them all. Nothing is done when `users` was no list.
     */
    public static void putBack(Map<String, Object> after, Object usersStored) {
        if (!(usersStored instanceof List<Object>)) return;
        List<Object> stored = (List<Object>) usersStored;
        List<Object> users = (List<Object>) after.get('users');
        for (Integer i = 0; i < stored.size(); i++) {
            if (stored[i] === users[i]) continue;
            Map<String, Object> was = (Map<String, Object>) stored[i];
            Map<String, Object> user = (Map<String, Object>) users[i];
            if (was.containsKey('Removed')) user.put('Removed', was.get('Removed'));
            else user.remove('Removed');
        }
    }

    /** The sign-ins in `users` that are removed, as stored: every entry with that id says so. */
    public static Set<String> removed(Map<String, Object> center) {
        Set<String> found = new Set<String>();
        Set<String> others = new Set<String>();
        if (center == null) return found;
        for (Map<String, Object> user : KvellMay.records(center.get('users'))) {
            Object removed = user.get('Removed');
            if (removed instanceof Boolean && (Boolean) removed) found.add(KvellMay.idOf(user.get('Id')));
            else others.add(KvellMay.idOf(user.get('Id')));
        }
        found.removeAll(others);
        found.remove(null);
        return found;
    }

    /** Every id in `users` of the person this id is one of; none when no entry, or several, have it, or it says no person. */
    public static Set<String> signInsOf(Map<String, Object> center, String id) {
        Set<String> found = new Set<String>();
        if (center == null) return found;
        List<Map<String, Object>> users = KvellMay.records(center.get('users'));
        Map<String, Object> named = KvellMay.heldOnce(users).get(id);
        String person = named == null ? null : KvellMay.idOf(named.get('Person'));
        if (person == null) return found;
        for (Map<String, Object> user : users) {
            if (person.equals(KvellMay.idOf(user.get('Person')))) found.add(KvellMay.idOf(user.get('Id')));
        }
        found.remove(null);
        return found;
    }

    /** Those of these ids that are written as a Salesforce account's, whether there is one or not. */
    public static Set<Id> accounts(Set<String> ids) {
        Set<Id> found = new Set<Id>();
        for (String text : ids) {
            Id id = idIn(text);
            if (id != null && id.getSObjectType() == User.SObjectType && text.equals((String) id)) found.add(id);
        }
        return found;
    }

    /** Those of these parts that are written as a location's. */
    public static Set<Id> departments(Set<String> parts) {
        Set<Id> found = new Set<Id>();
        for (String text : parts) {
            Id id = idIn(text);
            if (id != null && id.getSObjectType() == Kvell_Center__c.SObjectType && text.equals((String) id)) found.add(id);
        }
        return found;
    }

    /** Text as an id of a kind of record this org has, 15 characters or 18; null for anything else. */
    public static Id idIn(String text) {
        try {
            Id id = text == null ? null : Id.valueOf(text);
            return id == null || id.getSObjectType() == null ? null : id;
        } catch (Exception e) {
            return null;
        }
    }

    /** Everyone who holds Kvell Admin, turned off or not, and everyone in `users` with an account, by name. */
    public static List<User> everyone(Map<String, Object> center) {
        Set<String> listed = new Set<String>();
        for (Map<String, Object> user : KvellMay.records(center.get('users'))) {
            if (KvellMay.idOf(user.get('Id')) != null) listed.add(KvellMay.idOf(user.get('Id')));
        }
        Set<Id> found = accounts(listed);
        String setName = KvellAccess.ADMIN_SET;
        for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSet.Name = :setName WITH SYSTEM_MODE]) found.add(a.AssigneeId);
        for (PermissionSetAssignment a : [
            SELECT AssigneeId FROM PermissionSetAssignment
            WHERE PermissionSetGroupId IN (SELECT PermissionSetGroupId FROM PermissionSetGroupComponent WHERE PermissionSet.Name = :setName) WITH SYSTEM_MODE
        ]) found.add(a.AssigneeId);
        return named(found);
    }

    /** These people with their names, and what tells two of one name apart, by name. */
    public static List<User> named(Set<Id> people) {
        return [SELECT Id, Name, Email, Username FROM User WHERE Id IN :people WITH SYSTEM_MODE ORDER BY Name, Id];
    }

    /** What every location is called, by its id. */
    public static Map<String, String> departmentNames() {
        Map<String, String> found = new Map<String, String>();
        for (Kvell_Center__c c : [SELECT Id, Name FROM Kvell_Center__c WITH SYSTEM_MODE]) found.put((String) c.Id, c.Name);
        return found;
    }

    /**
     * The locations every one of these people opens today by the access question, nobody turned off among them; none when
     * there are no people. It is about people who may not be signed in (KvellLocations.openTo), so whether Salesforce shows
     * them a location yet isn't asked.
     */
    public static Set<Id> openTo(Set<Id> people) {
        Set<Id> found = new Set<Id>();
        if (people.isEmpty()) return found;
        Set<String> asked = new Set<String>();
        for (Id person : people) asked.add((String) person);
        Set<String> parts = new Set<String>();
        for (Kvell_Center__c c : [SELECT Id FROM Kvell_Center__c WITH SYSTEM_MODE]) parts.add((String) c.Id);
        Map<String, Object> center = KvellAccessStore.read();
        Map<String, Set<String>> open = KvellMay.whoOpens(handedOver(center, off(center)), parts, day(center));
        for (String part : parts) {
            if (open.get(part).containsAll(asked)) found.add((Id) part);
        }
        return found;
    }
}
