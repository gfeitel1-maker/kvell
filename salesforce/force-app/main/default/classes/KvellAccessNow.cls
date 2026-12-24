/**
 * The access records of a center moved over, as they stand at this moment (docs/engineering/access-salesforce.md, "Ids, day
 * and people"): the center's own day, and who in them is turned off in Salesforce. Whoever asks KvellMay asks it of `handedOver`,
 * so someone turned off opens nothing and never counts as a super admin; KvellAccessStore does for whoever is signed in.
 * It reads for whoever is signed in and decides nothing about who may: openTo gives KvellMay's own answer.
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

    /**
     * The ids in `users` turned off: no active, unfrozen Salesforce account holding Kvell Admin, on its own or through a
     * group, has that very id (18 characters). Three queries, however many there are.
     */
    public static Set<String> off(Map<String, Object> center) {
        Set<String> found = new Set<String>();
        if (center == null) return found;
        for (Map<String, Object> user : KvellMay.records(center.get('users'))) {
            String id = KvellMay.idOf(user.get('Id'));
            if (id != null) found.add(id);
        }
        Set<Id> admins = KvellAccess.holders(KvellAccess.ADMIN_SET);
        Set<Id> frozen = new Set<Id>();
        for (UserLogin account : [SELECT UserId FROM UserLogin WHERE UserId IN :admins AND IsFrozen = true WITH SYSTEM_MODE]) frozen.add(account.UserId);
        for (Id admin : admins) {
            if (!frozen.contains(admin)) found.remove((String) admin);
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
        if (center == null || !(center.get('users') instanceof List<Object>)) return center;
        List<Object> users = new List<Object>();
        for (Object entry : (List<Object>) center.get('users')) {
            if (entry instanceof Map<String, Object> && off.contains(KvellMay.idOf(((Map<String, Object>) entry).get('Id')))) {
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
