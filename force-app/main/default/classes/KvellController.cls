/**
 * Loads a center's records for the Kvell screens. It only queries: kvellRecords (JavaScript) turns
 * the records into what the coverage rules take, so the rules and their translation are tested
 * without an org. Runs as the signed-in admin: sharing and field access apply (user mode).
 */
public with sharing class KvellController {
    /**
     * Everything needed to plan the dates from fromDate to toDate (both included): the setup
     * records whole, and the dated records (daily counts, absences, covers) in range. Special days
     * come from fromDate onward with no last date, so Setup can list, check and change one planned
     * beyond the dates held (SETUP-13).
     */
    @AuraEnabled(cacheable=false)
    public static Map<String, List<SObject>> loadCenter(Date fromDate, Date toDate) {
        if (fromDate == null || toDate == null || toDate < fromDate || fromDate.daysBetween(toDate) > 62) {
            throw refusal('Choose a date range of up to two months.');
        }
        Map<String, List<SObject>> result = new Map<String, List<SObject>>();
        result.put('centers', [
            SELECT Id, Name, Open_Time__c, Close_Time__c, Open_Weekdays__c, Time_Zone__c, Words__c,
                Absence_Reasons__c, Channels__c, Default_Channel__c
            FROM Kvell_Center__c WITH USER_MODE ORDER BY Id
        ]);
        result.put('ageGroups', [
            SELECT Id, Name, Children_Per_Teacher__c, Nap_Children_Per_Teacher__c
            FROM Kvell_Age_Group__c WITH USER_MODE ORDER BY Id
        ]);
        result.put('rooms', [
            SELECT Id, Name, Display_Order__c, Active__c, Child_Count__c, Nap_Start__c, Nap_End__c
            FROM Kvell_Room__c WITH USER_MODE ORDER BY Id
        ]);
        result.put('roomAgeGroups', [
            SELECT Id, Room__c, Age_Group__c FROM Kvell_Room_Age_Group__c WITH USER_MODE ORDER BY Id
        ]);
        result.put('teachers', [
            SELECT Id, Name, Role__c, Active__c, Qualified_As_Lead__c, Email__c, Mobile__c FROM Kvell_Teacher__c WITH USER_MODE ORDER BY Id
        ]);
        result.put('usualBlocks', [
            SELECT Id, Teacher__c, Kind__c, Room__c, Weekday__c, Start_Time__c, End_Time__c,
                Effective_From__c, Effective_Until__c
            FROM Kvell_Usual_Block__c
            WHERE (Effective_From__c = null OR Effective_From__c <= :toDate)
                AND (Effective_Until__c = null OR Effective_Until__c >= :fromDate)
            WITH USER_MODE ORDER BY Id
        ]);
        result.put('dailyCounts', [
            SELECT Id, Room__c, Date__c, Count__c, Source__c FROM Kvell_Daily_Count__c
            WHERE Date__c >= :fromDate AND Date__c <= :toDate WITH USER_MODE ORDER BY Id
        ]);
        result.put('absences', [
            SELECT Id, Teacher__c, Date__c, Start_Time__c, End_Time__c, Reason__c, Request__c FROM Kvell_Absence__c
            WHERE Date__c >= :fromDate AND Date__c <= :toDate WITH USER_MODE ORDER BY Id
        ]);
        result.put('covers', [
            SELECT Id, Teacher__c, Room__c, Date__c, Start_Time__c, End_Time__c FROM Kvell_Cover__c
            WHERE Date__c >= :fromDate AND Date__c <= :toDate WITH USER_MODE ORDER BY Id
        ]);
        List<Kvell_Special_Day__c> specialDays = [
            SELECT Id, Name, Date__c, Closed__c, Open_Time__c, Close_Time__c FROM Kvell_Special_Day__c
            WHERE Date__c >= :fromDate WITH USER_MODE ORDER BY Id
        ];
        result.put('specialDays', specialDays);
        // Every request not yet accepted, new or set aside, whatever its dates (or none), so one set
        // aside can always be found and moved back; others in the range (D65); and accepted ones
        // still to come or still running, so a later request can be compared with them (LEAVE-25).
        // Newest first, so if there are ever more than 2000 the oldest are the ones left out.
        List<Kvell_Request__c> requests = [
            SELECT Id, Teacher__c, Source__c, Kind__c, Status__c, Text__c, From__c, Start_Date__c, End_Date__c,
                Start_Time__c, End_Time__c, Checked__c, Replaces__c, Separate__c, CreatedDate
            FROM Kvell_Request__c
            WHERE Status__c IN ('New', 'Set aside') OR (Start_Date__c >= :fromDate AND Start_Date__c <= :toDate)
                OR (Status__c = 'Accepted' AND (Start_Date__c > :toDate OR End_Date__c >= :fromDate))
            WITH USER_MODE ORDER BY CreatedDate DESC, Id DESC LIMIT 2000
        ];
        // The earlier requests these change, whatever their status or dates, so each change can say
        // what it replaces (LEAVE-27); a replaced request loads only like this or in the range.
        Set<Id> loaded = new Map<Id, Kvell_Request__c>(requests).keySet();
        Set<Id> linked = new Set<Id>();
        for (Kvell_Request__c r : requests) {
            if (r.Replaces__c != null && !loaded.contains(r.Replaces__c)) linked.add(r.Replaces__c);
        }
        if (!linked.isEmpty()) {
            requests.addAll([
                SELECT Id, Teacher__c, Source__c, Kind__c, Status__c, Text__c, From__c, Start_Date__c, End_Date__c,
                    Start_Time__c, End_Time__c, Checked__c, Replaces__c, Separate__c, CreatedDate
                FROM Kvell_Request__c WHERE Id IN :linked WITH USER_MODE ORDER BY CreatedDate DESC, Id DESC
            ]);
        }
        result.put('requests', requests);
        result.put('specialDayRooms', [
            SELECT Id, Special_Day__c, Room__c FROM Kvell_Special_Day_Room__c
            WHERE Special_Day__c IN :specialDays WITH USER_MODE ORDER BY Id
        ]);
        return result;
    }

    /**
     * Saves a cover the admin chose in Assign cover. Times arrive as "HH:MM". The rules have
     * already shown its effects; validation rules still refuse impossible times (R11). Every
     * other refusal is a sentence an admin can act on, never Salesforce's own wording (ACT-7).
     */
    @AuraEnabled
    public static Id addCover(Id teacherId, Id roomId, Date coverDate, String startTime, String endTime) {
        if (teacherId == null) throw refusal('Choose a teacher.');
        if (roomId == null) throw refusal('Choose a room.');
        if (coverDate == null) throw refusal('Choose a date.');
        if (String.isBlank(startTime)) throw refusal('Choose a start time.');
        if (String.isBlank(endTime)) throw refusal('Choose an end time.');
        Time startAt = wallClock(startTime);
        Time endAt = wallClock(endTime);
        if (!Schema.SObjectType.Kvell_Cover__c.isCreateable()
            || !Schema.SObjectType.Kvell_Teacher__c.isAccessible()
            || !Schema.SObjectType.Kvell_Room__c.isAccessible()) {
            throw refusal(NO_ACCESS);
        }
        if ([SELECT Id FROM Kvell_Teacher__c WHERE Id = :teacherId WITH USER_MODE].isEmpty()) {
            throw refusal('That teacher isn\'t in Kvell any more.');
        }
        if ([SELECT Id FROM Kvell_Room__c WHERE Id = :roomId WITH USER_MODE].isEmpty()) {
            throw refusal('That room isn\'t in Kvell any more.');
        }
        Kvell_Cover__c cover = new Kvell_Cover__c(
            Teacher__c = teacherId, Room__c = roomId, Date__c = coverDate, Start_Time__c = startAt, End_Time__c = endAt
        );
        try {
            insert as user cover;
        } catch (DmlException e) {
            throw refusal(e.getDmlMessage(0)); // a validation rule's own words, not Salesforce's wrapper
        } catch (SecurityException e) {
            throw refusal(NO_ACCESS); // user mode refused the object or a field
        }
        return cover.Id;
    }

    private static final String NO_ACCESS =
        'You don\'t have access to Kvell. Ask your Salesforce administrator for the Kvell Admin permission set.';

    /** "HH:MM" on a 24-hour clock, 00:00 to 23:59. */
    private static Time wallClock(String value) {
        if (!Pattern.matches('([01]\\d|2[0-3]):[0-5]\\d', value)) {
            throw refusal('"' + value + '" isn\'t a time. Use hours and minutes, like 09:30.');
        }
        return Time.newInstance(Integer.valueOf(value.left(2)), Integer.valueOf(value.right(2)), 0, 0);
    }

    /** A refusal the screen can show: without setMessage, getMessage() hides the text in tests. */
    private static AuraHandledException refusal(String message) {
        AuraHandledException e = new AuraHandledException(message);
        e.setMessage(message);
        return e;
    }
}
