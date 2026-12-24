/**
 * The access records of a center moved over, as they stand at this moment (docs/engineering/access-salesforce.md, "Ids, day
 * and people"): the center's own day, and who in them is turned off in Salesforce. Whoever asks KvellMay about anyone but the
 * person signed in asks it of `handedOver`, so someone turned off opens nothing and never counts as a super admin.
 * It reads for whoever is signed in and decides nothing about who may.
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
        Datetime now = Test.isRunningTest() && atInTest != null ? atInTest : Datetime.now();
        return now.format('yyyy-MM-dd', zone);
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
}
