/**
 * The Kvell file (docs/protocol/file.md): everything one location holds, read a part at a time so a
 * whole center is never too much for one request. It only reads, as the signed-in admin (user mode,
 * with sharing); what a file brings in is saved by Kvell's one door (KvellDoor, the `fill` step).
 */
public with sharing class KvellFile {
    private static final Integer AT_ONCE = 200;
    @TestVisible
    private static Integer ENTRIES_AT_ONCE = 20; // of the history, each naming up to 200 records

    /** Each list of a file: the object, and the fields kvellRecords reads (salesforce/metadata.test.js checks them). */
    private static final Map<String, List<String>> LISTS = new Map<String, List<String>>{
        'centers' => new List<String>{ 'Kvell_Center__c', 'Name, Open_Time__c, Close_Time__c, Open_Weekdays__c, Time_Zone__c, Words__c, Absence_Reasons__c, Channels__c, Default_Channel__c, Setup_Done__c, Drafts_Off__c, Tell_Room__c, Hours_For_Payroll__c, Pay_Period__c, Pay_Period_From__c, Breaks_In_Totals__c, Cycle_Weeks__c, Week_Marks__c, Notice_Needed__c, Form_Words__c, Note_Room_Out__c, Center_Contact__c, Tell_Teacher__c, Teachers_Email__c, Form_Off__c, Sheet__c' },
        'ageGroups' => new List<String>{ 'Kvell_Age_Group__c', 'Name, Children_Per_Teacher__c, Nap_Children_Per_Teacher__c' },
        'rooms' => new List<String>{ 'Kvell_Room__c', 'Name, Display_Order__c, Active__c, Child_Count__c, Nap_Start__c, Nap_End__c, Open_Time__c, Close_Time__c, Needs__c' },
        'roomAgeGroups' => new List<String>{ 'Kvell_Room_Age_Group__c', 'Room__c, Age_Group__c' },
        'teachers' => new List<String>{ 'Kvell_Teacher__c', 'Name, Role__c, Active__c, First_Day__c, Inactive_From__c, Qualified_As_Lead__c, Email__c, Mobile__c, Employee_Number__c, Preferred_Channel__c, Erased__c' },
        'usualBlocks' => new List<String>{ 'Kvell_Usual_Block__c', 'Teacher__c, Kind__c, Room__c, Weekday__c, Start_Time__c, End_Time__c, Effective_From__c, Effective_Until__c, Repeats__c, Dates__c, Weeks__c' },
        'absences' => new List<String>{ 'Kvell_Absence__c', 'Teacher__c, Date__c, Start_Time__c, End_Time__c, Reason__c, Request__c' },
        'covers' => new List<String>{ 'Kvell_Cover__c', 'Teacher__c, Room__c, Program__c, Date__c, Start_Time__c, End_Time__c, Stands_In_For__c' },
        'overrides' => new List<String>{ 'Kvell_Override__c', 'Room__c, Date__c, Start_Time__c, End_Time__c, Note__c, CreatedDate, CreatedBy.FirstName, CreatedBy.Name' },
        'meetings' => new List<String>{ 'Kvell_Meeting__c', 'Teacher__c, Label__c, Meeting_Key__c, Repeats__c, Weekday__c, Dates__c, Weeks__c, Start_Time__c, End_Time__c, Effective_From__c, Effective_Until__c' },
        'dayChanges' => new List<String>{ 'Kvell_Day_Change__c', 'Teacher__c, Date__c, Kind__c, Usual_Start_Time__c, Usual_End_Time__c, Start_Time__c, End_Time__c, Switch_Key__c' },
        'specialDays' => new List<String>{ 'Kvell_Special_Day__c', 'Name, Date__c, Closed__c, No_New_Time_Off__c, Open_Time__c, Close_Time__c, Repeat_Until__c, Skipped_Dates__c, From_Calendar__c' },
        'specialDayRooms' => new List<String>{ 'Kvell_Special_Day_Room__c', 'Special_Day__c, Room__c' },
        'programs' => new List<String>{ 'Kvell_Program__c', 'Name, Active__c, Room__c, Place__c, Start_Time__c, End_Time__c, Age_Group__c, Child_Count__c, Staff_Needed__c' },
        'programDays' => new List<String>{ 'Kvell_Program_Day__c', 'Program__c, Date__c, Repeat_Until__c, Skipped_Dates__c, Start_Time__c, End_Time__c' },
        'requests' => new List<String>{ 'Kvell_Request__c', 'Teacher__c, Source__c, Kind__c, Status__c, Text__c, From__c, Start_Date__c, End_Date__c, Start_Time__c, End_Time__c, Checked__c, Replaces__c, Separate__c, CreatedDate' },
        'messages' => new List<String>{ 'Kvell_Message__c', 'Teacher__c, Date__c, Subject__c, Body__c, Kvell_Text__c, Before__c, Status__c, Channel__c, Kind__c, Edited__c, Edited_By__r.FirstName, Changed_Since_Edit__c, Sent_At__c, Sent_By__r.Name, Result__c' },
        'messageTemplates' => new List<String>{ 'Kvell_Message_Template__c', 'Name, Kind__c, Subject__c, Body__c, Fields__c' },
        'calendarEvents' => new List<String>{ 'Kvell_Calendar_Event__c', 'Name, Event_Key__c, First_Day__c, Last_Day__c, Event_Print__c, Dates_Print__c' },
        'changes' => new List<String>{ 'Kvell_Change__c', 'Label__c, Area__c, Action__c, From_File__c, CreatedDate, CreatedBy.Name' }
    };

    /**
     * FILE-1, FILE-3: one list's records at one location the admin can open, by Id, those after
     * `afterId`: { records, more }. The history comes as its labels only, never what a change touched (D25).
     */
    @AuraEnabled
    public static Map<String, Object> readPart(String locationId, String kind, String afterId) {
        Kvell_Center__c location;
        try {
            location = KvellLocations.named(KvellLocations.all(), locationId);
        } catch (Exception e) {
            if (KvellAnswers.isAccess(e)) throw KvellAnswers.refusal(KvellAnswers.NO_ACCESS);
            throw e;
        }
        // FILE-21: the center's last ID number, kept apart from the locations, goes in the file with them.
        if (location != null && kind == 'idLast') {
            return new Map<String, Object>{ 'records' => new List<Map<String, Object>>{ new Map<String, Object>{ 'Last__c' => KvellIdNumbers.lastMade() } }, 'more' => false };
        }
        if (location == null || !LISTS.containsKey(kind)) {
            throw KvellAnswers.refusal('That ' + KvellAnswers.word('location', 'location') + ' isn\'t available. Please reload the page.');
        }
        Id here = location.Id;
        Id after = String.isBlank(afterId) ? null : Id.valueOf(afterId);
        String o = LISTS.get(kind)[0];
        Integer most = AT_ONCE + 1;
        try {
            List<SObject> records = Database.queryWithBinds(
                'SELECT Id, ' + LISTS.get(kind)[1] + ' FROM ' + o + ' WHERE ' + KvellLocations.pathOf(o) + ' = :here'
                    + (after == null ? '' : ' AND Id > :after') + ' ORDER BY Id LIMIT :most',
                new Map<String, Object>{ 'here' => here, 'after' => after, 'most' => most }, AccessLevel.USER_MODE
            );
            Boolean more = records.size() == most;
            if (more) records.remove(AT_ONCE);
            return new Map<String, Object>{ 'records' => records, 'more' => more };
        } catch (Exception e) {
            // Someone who may not see everything there saves no file of it, never one with holes (FILE-3).
            if (KvellAnswers.isAccess(e)) throw KvellAnswers.refusal(KvellAnswers.NO_ACCESS);
            throw e;
        }
    }

    /**
     * FILE-8: what the signed-in admin has already brought in of the file `fileGroup` names, so it can go on after a
     * failure: { location, refs (the file's name for each record -> its Id), next }, in pages: those
     * after `afterId`, `next` being what to ask for the page after, or null. Null when nothing, or
     * when anything else has been done there since.
     */
    @AuraEnabled
    public static Map<String, Object> soFar(String fileGroup, String afterId) {
        Id me = UserInfo.getUserId();
        if (!KvellDoor.isFile(fileGroup)) return null;
        List<Kvell_Change__c> latest = [
            SELECT Center__c, CreatedDate FROM Kvell_Change__c WHERE Group__c = :fileGroup AND CreatedById = :me
            WITH USER_MODE ORDER BY CreatedDate DESC, Id DESC LIMIT 1
        ];
        if (latest.isEmpty() || !KvellDoor.onlyFrom(latest[0].Center__c, fileGroup)) return null;
        Id location = latest[0].Center__c;
        if (KvellLocations.isRefused(location)) return null; // moved over, and no longer theirs to open
        // Changed in Salesforce's own pages since it stopped: going on would hide that (FILE-10). A request that came in doesn't stop it.
        if (String.isBlank(afterId) && KvellLocations.changedSince(location, latest[0].CreatedDate, new Set<String>{ 'Kvell_Request__c' })) return null;
        Id after = String.isBlank(afterId) ? Id.valueOf(Kvell_Change__c.SObjectType.getDescribe().getKeyPrefix() + '000000000000') : Id.valueOf(afterId);
        Map<String, Object> refs = new Map<String, Object>();
        Integer count = 0;
        Id last;
        for (Kvell_Change__c c : [
            SELECT Id, Records__c FROM Kvell_Change__c WHERE Center__c = :location AND Group__c = :fileGroup AND Id > :after
            WITH USER_MODE ORDER BY Id LIMIT :ENTRIES_AT_ONCE
        ]) {
            count++;
            last = c.Id;
            for (Object raw : (List<Object>) JSON.deserializeUntyped(c.Records__c)) {
                Map<String, Object> r = (Map<String, Object>) raw;
                if (r.get('from') != null) refs.put((String) r.get('from'), r.get('id'));
            }
        }
        return new Map<String, Object>{ 'location' => location, 'refs' => refs, 'next' => count == ENTRIES_AT_ONCE ? last : null };
    }
}
