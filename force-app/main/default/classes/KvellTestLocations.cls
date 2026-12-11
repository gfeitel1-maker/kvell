/** The locations a test's records belong to (D119). Every name is invented. */
@IsTest
public class KvellTestLocations {
    private static Id mine;

    /** The test's first location, made when it has none yet. */
    public static Id here() {
        if (mine == null) {
            List<Kvell_Center__c> found = [SELECT Id FROM Kvell_Center__c ORDER BY CreatedDate, Id LIMIT 1];
            mine = found.isEmpty() ? add('Example Center', 'America/New_York') : found[0].Id;
        }
        return mine;
    }

    /** Another location. */
    public static Id add(String name, String zone) {
        Kvell_Center__c c = new Kvell_Center__c(
            Name = name, Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0),
            Open_Weekdays__c = 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c = zone
        );
        insert c;
        return c.Id;
    }
}
