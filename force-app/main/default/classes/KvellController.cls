/**
 * Loads a center's records for the Kvell screens. It only queries: kvellRecords (JavaScript) turns
 * the records into what the coverage rules take, so the rules and their translation are tested
 * without an org. Runs as the signed-in admin: sharing and field access apply (user mode).
 */
public with sharing class KvellController {
    /**
     * Everything needed to plan the dates from fromDate to toDate (both included): the setup
     * records whole (special programs among them), and the dated records (absences, covers,
     * overrides) in range. Special days, and the days special programs are placed on,
     * come from fromDate onward with no last date, so Setup can list, check and change one planned
     * beyond the dates held (SETUP-13), with any that repeat into the range from before it (R23).
     * Daily child counts are not read: ratio is judged by each room's set child count (R26, D92).
     */
    @AuraEnabled(cacheable=false)
    public static Map<String, List<SObject>> loadCenter(Date fromDate, Date toDate) {
        if (fromDate == null || toDate == null || toDate < fromDate || fromDate.daysBetween(toDate) > 62) {
            throw refusal('Choose a date range of up to two months.');
        }
        Map<String, List<SObject>> result = new Map<String, List<SObject>>();
        result.put('centers', [
            SELECT Id, Name, Open_Time__c, Close_Time__c, Open_Weekdays__c, Time_Zone__c, Words__c,
                Absence_Reasons__c, Channels__c, Default_Channel__c, Kvell_Email__c
            FROM Kvell_Center__c WITH USER_MODE ORDER BY Id
        ]);
        result.put('ageGroups', [
            SELECT Id, Name, Children_Per_Teacher__c, Nap_Children_Per_Teacher__c
            FROM Kvell_Age_Group__c WITH USER_MODE ORDER BY Id
        ]);
        result.put('rooms', [
            SELECT Id, Name, Display_Order__c, Active__c, Child_Count__c, Nap_Start__c, Nap_End__c, Open_Time__c, Close_Time__c
            FROM Kvell_Room__c WITH USER_MODE ORDER BY Id
        ]);
        result.put('roomAgeGroups', [
            SELECT Id, Room__c, Age_Group__c FROM Kvell_Room_Age_Group__c WITH USER_MODE ORDER BY Id
        ]);
        result.put('teachers', [
            SELECT Id, Name, Role__c, Active__c, Qualified_As_Lead__c, Email__c, Mobile__c, Preferred_Channel__c
            FROM Kvell_Teacher__c WITH USER_MODE ORDER BY Id
        ]);
        result.put('usualBlocks', [
            SELECT Id, Teacher__c, Kind__c, Room__c, Weekday__c, Start_Time__c, End_Time__c,
                Effective_From__c, Effective_Until__c
            FROM Kvell_Usual_Block__c
            WHERE (Effective_From__c = null OR Effective_From__c <= :toDate)
                AND (Effective_Until__c = null OR Effective_Until__c >= :fromDate)
            WITH USER_MODE ORDER BY Id
        ]);
        result.put('absences', [
            SELECT Id, Teacher__c, Date__c, Start_Time__c, End_Time__c, Reason__c, Request__c FROM Kvell_Absence__c
            WHERE Date__c >= :fromDate AND Date__c <= :toDate WITH USER_MODE ORDER BY Id
        ]);
        result.put('covers', [
            SELECT Id, Teacher__c, Room__c, Program__c, Date__c, Start_Time__c, End_Time__c FROM Kvell_Cover__c
            WHERE Date__c >= :fromDate AND Date__c <= :toDate WITH USER_MODE ORDER BY Id
        ]);
        // Rooms the admin marked fine for a time (D92, R20), with who marked them and when.
        result.put('overrides', [
            SELECT Id, Room__c, Date__c, Start_Time__c, End_Time__c, Note__c, CreatedDate, CreatedById, CreatedBy.FirstName, CreatedBy.Name
            FROM Kvell_Override__c
            WHERE Date__c >= :fromDate AND Date__c <= :toDate WITH USER_MODE ORDER BY Id
        ]);
        List<Kvell_Special_Day__c> specialDays = [
            SELECT Id, Name, Date__c, Closed__c, Open_Time__c, Close_Time__c, Repeat_Until__c, Skipped_Dates__c FROM Kvell_Special_Day__c
            WHERE Date__c >= :fromDate OR Repeat_Until__c >= :fromDate WITH USER_MODE ORDER BY Id
        ];
        result.put('specialDays', specialDays);
        // Special programs (D106, DATA-29): every program, and the days they are placed on from
        // fromDate onward, with any that repeat into the range from before it, as special days are.
        result.put('programs', [
            SELECT Id, Name, Active__c, Room__c, Place__c, Start_Time__c, End_Time__c, Age_Group__c, Child_Count__c, Staff_Needed__c
            FROM Kvell_Program__c WITH USER_MODE ORDER BY Id
        ]);
        result.put('programDays', [
            SELECT Id, Program__c, Date__c, Repeat_Until__c, Skipped_Dates__c, Start_Time__c, End_Time__c FROM Kvell_Program_Day__c
            WHERE Date__c >= :fromDate OR Repeat_Until__c >= :fromDate WITH USER_MODE ORDER BY Id
        ]);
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
        // Messages to teachers (R18, MSG-11): every draft, whatever its date, so none waits unseen;
        // and those sent or failed in the last 30 days, for the history and to tell a new message
        // from a further one. Discarded ones stay in Salesforce only.
        Datetime monthAgo = Datetime.now().addDays(-30);
        result.put('messages', [
            SELECT Id, Teacher__c, Date__c, Subject__c, Body__c, Kvell_Text__c, Before__c, Status__c, Channel__c, Kind__c,
                Edited__c, Edited_By__c, Edited_By__r.FirstName, Changed_Since_Edit__c, Sent_At__c, Sent_By__r.Name, Result__c
            FROM Kvell_Message__c
            WHERE Status__c = 'Draft' OR (Status__c IN ('Sent', 'Failed') AND Sent_At__c >= :monthAgo)
            WITH USER_MODE ORDER BY Date__c, Id LIMIT 2000
        ]);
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
        Kvell_Cover__c cover = coverFor(teacherId, roomId, coverDate, startTime, endTime);
        try {
            insert as user cover;
        } catch (DmlException e) {
            throw refusal(e.getDmlMessage(0)); // a validation rule's own words, not Salesforce's wrapper
        } catch (SecurityException e) {
            throw refusal(NO_ACCESS); // user mode refused the object or a field
        }
        return cover.Id;
    }

    /**
     * A cover checked as addCover checks it (ACT-7), not yet saved: the door (KvellDoor) saves it
     * with its history entry, after looking at what changed since the admin's records were read.
     */
    public static Kvell_Cover__c coverFor(Id teacherId, Id roomId, Date coverDate, String startTime, String endTime) {
        return coverFor(teacherId, roomId, null, coverDate, startTime, endTime);
    }

    /**
     * The same for a room or a special program (D106, ACT-67): a cover names exactly one of the two,
     * refused in plain words otherwise (ACCESS-38).
     */
    public static Kvell_Cover__c coverFor(Id teacherId, Id roomId, Id programId, Date coverDate, String startTime, String endTime) {
        if (teacherId == null) throw refusal('Choose a teacher.');
        if (roomId != null && programId != null) throw refusal('A cover is for one room or one special program, not both.');
        if (roomId == null && programId == null) throw refusal('Choose a room.');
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
        if (programId != null) {
            if ([SELECT Id FROM Kvell_Program__c WHERE Id = :programId WITH USER_MODE].isEmpty()) {
                throw refusal('That special program isn\'t in Kvell any more.');
            }
            return new Kvell_Cover__c(
                Teacher__c = teacherId, Program__c = programId, Date__c = coverDate, Start_Time__c = startAt, End_Time__c = endAt
            );
        }
        if ([SELECT Id FROM Kvell_Room__c WHERE Id = :roomId WITH USER_MODE].isEmpty()) {
            throw refusal('That room isn\'t in Kvell any more.');
        }
        return new Kvell_Cover__c(
            Teacher__c = teacherId, Room__c = roomId, Date__c = coverDate, Start_Time__c = startAt, End_Time__c = endAt
        );
    }

    /**
     * Kvell's one door for every change a screen makes (HIST): addCover, saveRecord(s) and
     * removeRecord, as steps run all or nothing with their history entry, refused with nothing saved
     * when someone saved a record since `seen`; and Undo (R15). Answers in plain words, never throws.
     */
    @AuraEnabled
    public static Map<String, Object> applyChange(String change) {
        return KvellDoor.apply(change);
    }

    /**
     * What changed since `since` (an ISO date and time from an earlier answer), newest first, at most
     * 50, and the server's time now, which a screen hands back as `seen` with its next change and as
     * `since` with its next ask (D93, HIST). Cheap: one query. With no `since`, only the time now.
     */
    @AuraEnabled
    public static Map<String, Object> changesSince(String since) {
        if (!Schema.SObjectType.Kvell_Change__c.isAccessible()) throw refusal(NO_ACCESS);
        Datetime now = Datetime.now();
        List<Map<String, Object>> entries = new List<Map<String, Object>>();
        if (String.isNotBlank(since)) {
            Datetime after = whenGiven(since);
            // Whole seconds, as Salesforce keeps them, so an entry made in the same second is never
            // missed (the screen skips the ones it has already seen).
            Datetime fromAt = Datetime.newInstanceGmt(after.dateGmt(), Time.newInstance(after.hourGmt(), after.minuteGmt(), after.secondGmt(), 0));
            for (Kvell_Change__c c : [
                SELECT Id, Label__c, Area__c, Action__c, CreatedById, CreatedBy.FirstName, CreatedBy.Name, CreatedDate
                FROM Kvell_Change__c WHERE CreatedDate >= :fromAt WITH USER_MODE ORDER BY CreatedDate DESC, Id DESC LIMIT 50
            ]) {
                entries.add(historyEntry(c, null));
            }
        }
        return new Map<String, Object>{ 'now' => now, 'me' => UserInfo.getUserId(), 'entries' => entries };
    }

    private static final Set<String> HISTORY_AREAS = new Set<String>{ 'Covers', 'Absences', 'Schedules', 'Rooms', 'Teachers', 'Setup', 'Requests', 'Messages' };
    private static final Integer HISTORY_LIMIT = 200;

    /**
     * The history of one day on the center's clock (R16), newest first, of one area or all, at most
     * 200 (`more` says when older ones weren't shown). Labels only: what each change touched stays
     * in Salesforce, so no absence reason ever reaches a screen from here (D25).
     */
    @AuraEnabled
    public static Map<String, Object> loadHistory(String day, String area) {
        Date onDay;
        try {
            onDay = Date.valueOf(day);
        } catch (Exception e) {
            throw refusal('Choose a day.');
        }
        if (onDay == null) throw refusal('Choose a day.');
        if (String.isNotBlank(area) && !HISTORY_AREAS.contains(area)) throw refusal('Choose what to show.');
        if (!Schema.SObjectType.Kvell_Change__c.isAccessible()) throw refusal(NO_ACCESS);
        List<Kvell_Center__c> centers = [SELECT Id, Time_Zone__c FROM Kvell_Center__c WITH USER_MODE ORDER BY Id LIMIT 1];
        String zoneId = centers.isEmpty() || String.isBlank(centers[0].Time_Zone__c) ? UserInfo.getTimeZone().getID() : centers[0].Time_Zone__c;
        TimeZone zone = TimeZone.getTimeZone(zoneId);
        Datetime startAt = midnightIn(zone, onDay);
        Datetime endAt = midnightIn(zone, onDay.addDays(1));
        Set<String> areas = String.isBlank(area) ? HISTORY_AREAS : new Set<String>{ area };
        List<Kvell_Change__c> found = [
            SELECT Id, Label__c, Area__c, Action__c, Undoes__c, CreatedById, CreatedBy.FirstName, CreatedBy.Name, CreatedDate
            FROM Kvell_Change__c
            WHERE CreatedDate >= :startAt AND CreatedDate < :endAt AND Area__c IN :areas
            WITH USER_MODE ORDER BY CreatedDate DESC, Id DESC LIMIT 201
        ];
        Boolean more = found.size() > HISTORY_LIMIT;
        if (more) found.remove(HISTORY_LIMIT);
        Set<Id> undone = new Set<Id>();
        for (Kvell_Change__c c : [SELECT Id, Undoes__c FROM Kvell_Change__c WHERE Undoes__c IN :found WITH USER_MODE]) undone.add(c.Undoes__c);
        List<Map<String, Object>> entries = new List<Map<String, Object>>();
        for (Kvell_Change__c c : found) entries.add(historyEntry(c, undone.contains(c.Id)));
        return new Map<String, Object>{ 'entries' => entries, 'more' => more, 'me' => UserInfo.getUserId() };
    }

    private static Map<String, Object> historyEntry(Kvell_Change__c c, Boolean undone) {
        String first = c.CreatedBy?.FirstName;
        Map<String, Object> entry = new Map<String, Object>{
            'id' => c.Id, 'label' => c.Label__c, 'area' => c.Area__c, 'action' => c.Action__c, 'at' => c.CreatedDate,
            'byId' => c.CreatedById, 'by' => String.isBlank(first) ? c.CreatedBy?.Name : first, 'byName' => c.CreatedBy?.Name
        };
        if (undone != null) {
            entry.put('undone', undone);
            entry.put('isUndo', c.Undoes__c != null);
        }
        return entry;
    }

    /** Midnight starting `day` in `zone`, as a moment. */
    private static Datetime midnightIn(TimeZone zone, Date day) {
        Datetime noonGmt = Datetime.newInstanceGmt(day, Time.newInstance(12, 0, 0, 0));
        return Datetime.newInstanceGmt(day, Time.newInstance(0, 0, 0, 0)).addSeconds(-zone.getOffset(noonGmt) / 1000);
    }

    private static Datetime whenGiven(String iso) {
        try {
            return (Datetime) JSON.deserialize('"' + iso + '"', Datetime.class);
        } catch (Exception e) {
            throw refusal('Kvell couldn\'t read that time.');
        }
    }

    @TestVisible
    private static Boolean dailyLimitReachedInTest = false; // lets a test meet the daily email limit without sending 5,000 emails

    private static final String DAILY_LIMIT =
        'Salesforce\'s daily email limit for this org is used up, so nothing was sent. Try again tomorrow, or copy the message and send it yourself.';

    /**
     * Sends messages the admin reviewed (R18, R19; never on its own, D30). Email goes by Salesforce
     * email to the teacher's address, from the org; a Copy message was sent by the admin their own
     * way, so it is only marked sent. Each result is recorded on its message: Sent, or Failed with a
     * reason an admin can act on. A message already sent is never sent again. Returns the messages
     * as they now are. Salesforce limits how many emails an org sends a day (an edition's own
     * figure); when the batch wouldn't fit, none is sent and each says so (MSG-13).
     */
    @AuraEnabled
    public static List<Kvell_Message__c> sendMessages(List<Id> messageIds, String label) {
        if (messageIds == null || messageIds.isEmpty()) throw refusal('Choose a message to send.');
        if (!Schema.SObjectType.Kvell_Message__c.isUpdateable() || !Schema.SObjectType.Kvell_Teacher__c.isAccessible()) {
            throw refusal(NO_ACCESS);
        }
        List<Kvell_Message__c> messages = [
            SELECT Id, Teacher__c, Status__c, Channel__c, Subject__c, Body__c FROM Kvell_Message__c
            WHERE Id IN :messageIds WITH USER_MODE ORDER BY Id
        ];
        Set<Id> teacherIds = new Set<Id>();
        for (Kvell_Message__c m : messages) teacherIds.add(m.Teacher__c);
        Map<Id, Kvell_Teacher__c> teachers = new Map<Id, Kvell_Teacher__c>([
            SELECT Id, Email__c FROM Kvell_Teacher__c WHERE Id IN :teacherIds WITH USER_MODE ORDER BY Id
        ]);
        List<Kvell_Center__c> centers = [SELECT Id, Name FROM Kvell_Center__c WITH USER_MODE ORDER BY Id LIMIT 1];
        String sender = centers.isEmpty() ? 'Kvell' : centers[0].Name;
        Datetime now = Datetime.now();
        Id me = UserInfo.getUserId();
        List<Kvell_Message__c> changed = new List<Kvell_Message__c>();
        List<Kvell_Message__c> emailed = new List<Kvell_Message__c>();
        List<Messaging.SingleEmailMessage> emails = new List<Messaging.SingleEmailMessage>();
        for (Kvell_Message__c m : messages) {
            if (m.Status__c != 'Draft' && m.Status__c != 'Failed') continue; // sent or discarded: never sent (again)
            m.Sent_At__c = now;
            m.Sent_By__c = me;
            changed.add(m);
            if (m.Channel__c == 'Copy') {
                m.Status__c = 'Sent';
                m.Result__c = 'Copied and sent by the admin.';
                continue;
            }
            Kvell_Teacher__c teacher = teachers.get(m.Teacher__c);
            if (teacher == null || String.isBlank(teacher.Email__c)) {
                failed(m, 'No email address for this teacher. Add one on Teachers, or copy the message.');
                continue;
            }
            if (String.isBlank(m.Body__c)) {
                failed(m, 'The message is empty. Write something, or let Kvell write it again.');
                continue;
            }
            Messaging.SingleEmailMessage email = new Messaging.SingleEmailMessage();
            email.setToAddresses(new List<String>{ teacher.Email__c });
            email.setSubject(String.isBlank(m.Subject__c) ? 'A change to your day' : m.Subject__c);
            email.setPlainTextBody(m.Body__c);
            email.setSenderDisplayName(sender);
            email.setSaveAsActivity(false);
            emails.add(email);
            emailed.add(m);
        }
        if (!emails.isEmpty()) {
            if (!capacityFor(emails.size())) {
                for (Kvell_Message__c m : emailed) failed(m, DAILY_LIMIT);
            } else {
                try {
                    List<Messaging.SendEmailResult> results = Messaging.sendEmail(emails, false);
                    for (Integer i = 0; i < emailed.size(); i++) {
                        if (results[i].isSuccess()) {
                            emailed[i].Status__c = 'Sent';
                            emailed[i].Result__c = 'Sent by email.';
                        } else {
                            failed(emailed[i], 'Salesforce didn\'t send it: ' + results[i].getErrors()[0].getMessage());
                        }
                    }
                } catch (EmailException e) {
                    // Email turned off for the org (Setup, Deliverability), or not allowed for this user.
                    for (Kvell_Message__c m : emailed) failed(m, 'Salesforce couldn\'t send email from this org: ' + e.getMessage()
                        + ' Ask your Salesforce administrator to check email deliverability, or copy the message.');
                }
            }
        }
        // Save only what sending changes: the teacher link (master-detail) can't be changed, so a
        // record carrying it is refused in user mode.
        List<Kvell_Message__c> results = new List<Kvell_Message__c>();
        for (Kvell_Message__c m : changed) {
            results.add(new Kvell_Message__c(Id = m.Id, Status__c = m.Status__c, Result__c = m.Result__c,
                Sent_At__c = m.Sent_At__c, Sent_By__c = m.Sent_By__c));
        }
        try {
            update as user results;
            // The send is kept in the history (HIST); it can't be undone.
            if (!results.isEmpty()) KvellDoor.log(label, 'Messages', 'Sent', null, sentRecords(messages, results), null);
        } catch (DmlException e) {
            throw refusal(e.getDmlMessage(0));
        } catch (SecurityException e) {
            throw refusal(NO_ACCESS);
        }
        return changed;
    }

    /** Each message sent, with its status before and after, for the history. */
    private static List<Map<String, Object>> sentRecords(List<Kvell_Message__c> messages, List<Kvell_Message__c> results) {
        Map<Id, Kvell_Message__c> was = new Map<Id, Kvell_Message__c>(messages);
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (Kvell_Message__c r : results) {
            out.add(new Map<String, Object>{
                'o' => 'Kvell_Message__c', 'id' => r.Id, 'op' => 'update', 'name' => 'message',
                'before' => new Map<String, Object>{ 'Status__c' => was.get(r.Id)?.Status__c },
                'after' => new Map<String, Object>{ 'Status__c' => r.Status__c }
            });
        }
        return out;
    }

    /** Whether Salesforce's daily email limit leaves room for `count` more emails today. */
    private static Boolean capacityFor(Integer count) {
        if (Test.isRunningTest() && dailyLimitReachedInTest) return false;
        try {
            Messaging.reserveSingleEmailCapacity(count);
            return true;
        } catch (Exception e) {
            return false; // HandledException: the daily limit would be exceeded
        }
    }

    private static void failed(Kvell_Message__c m, String why) {
        m.Status__c = 'Failed';
        m.Result__c = why.abbreviate(255);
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
