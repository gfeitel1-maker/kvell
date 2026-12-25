/**
 * Loads one location's records (D119: a Kvell_Center__c and everything that belongs to it) for the Kvell screens. It only queries: kvellRecords (JavaScript) turns
 * the records into what the coverage rules take, so the rules and their translation are tested
 * without an org. Runs as the signed-in admin: sharing and field access apply (user mode).
 */
public with sharing class KvellController {
    /** DATA-43: with a new school year's first day, its covers are read from that day to this many days after. */
    private static final Integer FIRST_DAY_COVERS = 31;

    /**
     * Everything needed to plan the dates from fromDate to toDate (both included): the setup
     * records whole (special programs among them), and the dated records (absences, overrides) in
     * range; usual blocks still in force from fromDate on, however far ahead, and with firstDay (a new
     * school year's first day, D153, or null) the covers from it to 31 days after too (DATA-43). Special days, and the days special programs are placed on,
     * all come, whatever their dates, so the Calendar can show a whole school year and Setup can list,
     * check and change any of them (SETUP-13).
     * Daily child counts are not read: ratio is judged by each room's set child count (R26, D92).
     *
     * The location is the one asked for; with none asked for, or one the admin can't open, it is the
     * first by name (DATA-39). Nothing of any other location is read but its name.
     *
     * Answers { now, me, location, locations, noneToOpen, records, canErase }: `location` is the one loaded (null
     * when there is none yet, or, `noneToOpen` being true, none the admin can open, ACCESS-47) and
     * `locations` every one the admin can open, { id, name }, by name. Salesforce's time is read first, then the records, so every
     * record saved after `now` is one the admin hasn't seen; a change made from these records carries
     * `now` as when they were read (D93, HIST-3). `me` is the signed-in admin. A center moved over has one field
     * more, `peopleAndAccess`: what they may see of that screen (KvellAccessStore.peopleAndAccess), `severalDepartments`, true when
     * they open one of several, and, for people with a job at
     * another location too, `notHere`, `mayHaveChanged` and `redo` when there is any (KvellElsewhere.toldIn).
     */
    @AuraEnabled(cacheable=false)
    public static Map<String, Object> loadCenter(Date fromDate, Date toDate, String locationId, Date firstDay) {
        if (fromDate == null || toDate == null || toDate < fromDate || fromDate.daysBetween(toDate) > 62) {
            throw refusal('Choose a date range of up to two months.');
        }
        Map<String, Object> stamp = changesSince(null, null);
        KvellElsewhere.forget();
        List<Kvell_Center__c> all = KvellLocations.all();
        Id here = KvellLocations.toOpen(all, locationId)?.Id;
        List<Map<String, Object>> locations = new List<Map<String, Object>>();
        Set<Id> limited = KvellLocations.limited(all);
        if (here != null) KvellElsewhere.beforeRecords();
        for (Kvell_Center__c c : all) locations.add(new Map<String, Object>{ 'id' => c.Id, 'name' => c.Name, 'limited' => limited.contains(c.Id), 'removable' => c.Id == here && all.size() > 1 && KvellDoor.untouchedFromFile(here) });
        Map<String, Object> answer = new Map<String, Object>{
            'now' => stamp.get('now'), 'me' => stamp.get('me'), 'location' => here, 'locations' => locations,
            'noneToOpen' => KvellLocations.noneToOpen(all), 'records' => records(fromDate, toDate, here, firstDay),
            'canErase' => KvellAccess.canErase() // ACCESS-52: only an overseer is offered Erase
        };
        if (KvellAccessStore.movedOver()) {
            answer.put('peopleAndAccess', KvellAccessStore.peopleAndAccess());
            // SHOW-850: whoever opens one of several is told only that there are several.
            if (locations.size() == 1 && KvellAccessNow.departmentNames().size() > 1) answer.put('severalDepartments', true);
        }
        answer.putAll(KvellElsewhere.toldIn((Map<String, List<SObject>>) answer.get('records'), here, fromDate, toDate, firstDay, new Map<Id, Kvell_Center__c>(all).keySet())); // DATA-75
        if (KvellMove.isShown()) answer.put('move', true); // for whoever opened the center's move alone
        return answer;
    }

    /** The records loadCenter answers with, all of one location, read as the signed-in admin (user mode). */
    private static Map<String, List<SObject>> records(Date fromDate, Date toDate, Id here, Date firstDay) {
        Map<String, List<SObject>> result = new Map<String, List<SObject>>();
        result.put('centers', [
            SELECT Id, Name, Open_Time__c, Close_Time__c, Open_Weekdays__c, Time_Zone__c, Words__c,
                Absence_Reasons__c, Channels__c, Default_Channel__c, Kvell_Email__c, Setup_Done__c, Drafts_Off__c, Tell_Room__c, Hours_For_Payroll__c, Pay_Period__c, Pay_Period_From__c, Breaks_In_Totals__c, Cycle_Weeks__c, Week_Marks__c,
                Notice_Needed__c, Form_Words__c, Note_Room_Out__c, Center_Contact__c, Tell_Teacher__c, Teachers_Email__c, Form_Off__c, Sheet__c
            FROM Kvell_Center__c WHERE Id = :here WITH USER_MODE
        ]);
        result.put('ageGroups', [
            SELECT Id, Name, Children_Per_Teacher__c, Nap_Children_Per_Teacher__c
            FROM Kvell_Age_Group__c WHERE Center__c = :here WITH USER_MODE ORDER BY Id
        ]);
        result.put('rooms', [
            SELECT Id, Name, Display_Order__c, Active__c, Child_Count__c, Nap_Start__c, Nap_End__c, Open_Time__c, Close_Time__c, Needs__c
            FROM Kvell_Room__c WHERE Center__c = :here WITH USER_MODE ORDER BY Id
        ]);
        result.put('roomAgeGroups', [
            SELECT Id, Room__c, Age_Group__c FROM Kvell_Room_Age_Group__c WHERE Room__r.Center__c = :here WITH USER_MODE ORDER BY Id
        ]);
        result.put('teachers', [
            SELECT Id, Name, Role__c, Active__c, First_Day__c, Inactive_From__c, Qualified_As_Lead__c, Email__c, Mobile__c, Employee_Number__c, Preferred_Channel__c, Erased__c
            FROM Kvell_Teacher__c WHERE Center__c = :here WITH USER_MODE ORDER BY Id
        ]);
        // Usual blocks still in force on the first date or later, however far ahead they start, so a new
        // school year prepared months ahead is held (D153, DATA-43).
        result.put('usualBlocks', [
            SELECT Id, Teacher__c, Kind__c, Room__c, Weekday__c, Start_Time__c, End_Time__c,
                Effective_From__c, Effective_Until__c, Repeats__c, Dates__c, Weeks__c
            FROM Kvell_Usual_Block__c
            WHERE Teacher__r.Center__c = :here
                AND (Effective_Until__c = null OR Effective_Until__c >= :fromDate)
            WITH USER_MODE ORDER BY Id
        ]);
        result.put('absences', [
            SELECT Id, Teacher__c, Date__c, Start_Time__c, End_Time__c, Reason__c, Request__c FROM Kvell_Absence__c
            WHERE Teacher__r.Center__c = :here AND Date__c >= :fromDate AND Date__c <= :toDate WITH USER_MODE ORDER BY Id
        ]);
        // Covers in range, and while a new school year is prepared, those in the month from its first
        // day too (that day to 31 days after), so a leaver's can be named (D153, DATA-43). Bounded both ways.
        Date newFrom = firstDay == null ? fromDate : firstDay;
        Date newTo = firstDay == null ? toDate : firstDay.addDays(FIRST_DAY_COVERS);
        result.put('covers', [
            SELECT Id, Teacher__c, Room__c, Program__c, Date__c, Start_Time__c, End_Time__c, Stands_In_For__c FROM Kvell_Cover__c
            WHERE Teacher__r.Center__c = :here
                AND ((Date__c >= :fromDate AND Date__c <= :toDate) OR (Date__c >= :newFrom AND Date__c <= :newTo))
            WITH USER_MODE ORDER BY Id
        ]);
        // The meetings people are in (D195, R44, DATA-49), one record a person, every one still in force.
        result.put('meetings', [
            SELECT Id, Teacher__c, Label__c, Meeting_Key__c, Repeats__c, Weekday__c, Dates__c, Weeks__c, Start_Time__c, End_Time__c, Effective_From__c, Effective_Until__c FROM Kvell_Meeting__c
            WHERE Teacher__r.Center__c = :here AND (Effective_Until__c = null OR Effective_Until__c >= :fromDate)
            WITH USER_MODE ORDER BY Id
        ]);
        // A teacher's break or planning time changed for one date (D195, R43, DATA-48), in range.
        result.put('dayChanges', [
            SELECT Id, Teacher__c, Date__c, Kind__c, Usual_Start_Time__c, Usual_End_Time__c, Start_Time__c, End_Time__c, Switch_Key__c FROM Kvell_Day_Change__c
            WHERE Teacher__r.Center__c = :here AND Date__c >= :fromDate AND Date__c <= :toDate WITH USER_MODE ORDER BY Id
        ]);
        // Rooms the admin marked fine for a time (D92, R20), with who marked them and when.
        result.put('overrides', [
            SELECT Id, Room__c, Date__c, Start_Time__c, End_Time__c, Note__c, CreatedDate, CreatedById, CreatedBy.FirstName, CreatedBy.Name
            FROM Kvell_Override__c
            WHERE Room__r.Center__c = :here AND Date__c >= :fromDate AND Date__c <= :toDate WITH USER_MODE ORDER BY Id
        ]);
        List<Kvell_Special_Day__c> specialDays = [
            SELECT Id, Name, Date__c, Closed__c, No_New_Time_Off__c, Open_Time__c, Close_Time__c, Repeat_Until__c, Skipped_Dates__c, From_Calendar__c FROM Kvell_Special_Day__c
            WHERE Center__c = :here WITH USER_MODE ORDER BY Id
        ];
        result.put('specialDays', specialDays);
        // Special programs (D106, DATA-29): every program, and every day they are placed on,
        // as special days are.
        result.put('programs', [
            SELECT Id, Name, Active__c, Room__c, Place__c, Start_Time__c, End_Time__c, Age_Group__c, Child_Count__c, Staff_Needed__c
            FROM Kvell_Program__c WHERE Center__c = :here WITH USER_MODE ORDER BY Id
        ]);
        result.put('programDays', [
            SELECT Id, Program__c, Date__c, Repeat_Until__c, Skipped_Dates__c, Start_Time__c, End_Time__c FROM Kvell_Program_Day__c
            WHERE Center__c = :here WITH USER_MODE ORDER BY Id
        ]);
        // Every request not yet accepted, new or set aside, whatever its dates (or none), so one set
        // aside can always be found and moved back; others in the range (D65); and accepted ones
        // still to come or still running, so a later request can be compared with them (LEAVE-25).
        // Newest first, so if there are ever more than 2000 the oldest are the ones left out.
        List<Kvell_Request__c> requests = [
            SELECT Id, Teacher__c, Source__c, Kind__c, Status__c, Text__c, From__c, Start_Date__c, End_Date__c,
                Start_Time__c, End_Time__c, Checked__c, Replaces__c, Separate__c, CreatedDate
            FROM Kvell_Request__c
            WHERE Center__c = :here AND (Status__c IN ('New', 'Set aside') OR (Start_Date__c >= :fromDate AND Start_Date__c <= :toDate)
                OR (Status__c IN ('Accepted', 'Not approved') AND (Start_Date__c > :toDate OR End_Date__c >= :fromDate)))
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
                FROM Kvell_Request__c WHERE Center__c = :here AND Id IN :linked WITH USER_MODE ORDER BY CreatedDate DESC, Id DESC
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
            WHERE Teacher__r.Center__c = :here AND (Status__c = 'Draft' OR (Status__c IN ('Sent', 'Failed') AND Sent_At__c >= :monthAgo))
            WITH USER_MODE ORDER BY Date__c, Id LIMIT 2000
        ]);
        // The center's wording for Kvell's drafts and its ready-made messages, with fill-in fields (D116, MSG-44, MSG-46).
        result.put('messageTemplates', [
            SELECT Id, Name, Kind__c, Subject__c, Body__c, Fields__c FROM Kvell_Message_Template__c WHERE Center__c = :here WITH USER_MODE ORDER BY Name, Id
        ]);
        // The events of the school's calendar a file added days for, by school year (D158, SETUP-155).
        result.put('calendarEvents', [
            SELECT Id, Name, Event_Key__c, First_Day__c, Last_Day__c, Event_Print__c, Dates_Print__c FROM Kvell_Calendar_Event__c
            WHERE Center__c = :here WITH USER_MODE ORDER BY First_Day__c, Id
        ]);
        result.put('specialDayRooms', [
            SELECT Id, Special_Day__c, Room__c FROM Kvell_Special_Day_Room__c
            WHERE Special_Day__c IN :specialDays WITH USER_MODE ORDER BY Id
        ]);
        return result;
    }

    /**
     * Kvell's one door for every change a screen makes (HIST): a cover (the only way one is made,
     * HIST-19), saveRecord(s) and removeRecord, as steps run all or nothing with their history entry,
     * refused with nothing saved when someone saved a record since `seen`; and Undo (R15). Answers in
     * plain words, never throws.
     */
    @AuraEnabled
    public static Map<String, Object> applyChange(String change) {
        return KvellDoor.apply(change);
    }

    /**
     * What changed at one location since `since` (an ISO date and time from an earlier answer), newest first, at most
     * 50, and the server's time now, which a screen hands back as `seen` with its next change and as
     * `since` with its next ask (D93, HIST). Cheap: one query, and the few that ask whether the center is moved over and, if so, whether the location is theirs, and whether anyone has several jobs. With no `since`, only the time now.
     * `told` is there when what the location is told of someone's other job changed since, and says when, never who, what or where (DATA-79).
     */
    @AuraEnabled
    public static Map<String, Object> changesSince(String since, String locationId) {
        if (!Schema.SObjectType.Kvell_Change__c.isAccessible()) throw refusal(KvellAnswers.NO_ACCESS);
        Datetime now = Datetime.now();
        List<Map<String, Object>> entries = new List<Map<String, Object>>();
        String told = null;
        if (String.isNotBlank(since)) {
            Datetime after = whenGiven(since);
            Id here = String.isBlank(locationId) ? KvellLocations.toOpen(KvellLocations.all(), null)?.Id : KvellLocations.idOf(locationId);
            if (KvellLocations.isRefused(here)) here = null; // no entry belongs to none
            told = KvellElsewhere.toldSince(here, after);
            // Whole seconds, as Salesforce keeps them, so an entry made in the same second is never
            // missed (the screen skips the ones it has already seen).
            Datetime fromAt = Datetime.newInstanceGmt(after.dateGmt(), Time.newInstance(after.hourGmt(), after.minuteGmt(), after.secondGmt(), 0));
            for (Kvell_Change__c c : [
                SELECT Id, Label__c, Area__c, Action__c, CreatedById, CreatedBy.FirstName, CreatedBy.Name, CreatedDate
                FROM Kvell_Change__c WHERE Center__c = :here AND CreatedDate >= :fromAt WITH USER_MODE ORDER BY CreatedDate DESC, Id DESC LIMIT 50
            ]) {
                entries.add(historyEntry(c, null));
            }
        }
        Map<String, Object> answer = new Map<String, Object>{ 'now' => now, 'me' => UserInfo.getUserId(), 'entries' => entries };
        if (told != null) answer.put('told', told);
        return answer;
    }

    private static final Set<String> HISTORY_AREAS = new Set<String>{ 'Covers', 'Absences', 'Schedules', 'Rooms', 'Teachers', 'Setup', 'Requests', 'Messages' };
    private static final Integer HISTORY_LIMIT = 200;

    /**
     * One location's history of one day on its clock (R16), newest first, of one area or all, at most
     * 200 (`more` says when older ones weren't shown). Labels only, with the file and rows an import
     * came from (IMPORT-15): what each change touched stays in Salesforce, so no absence reason ever reaches a screen from here (D25).
     */
    @AuraEnabled
    public static Map<String, Object> loadHistory(String day, String area, String locationId) {
        Date onDay;
        try {
            onDay = Date.valueOf(day);
        } catch (Exception e) {
            throw refusal('Choose a day.');
        }
        if (onDay == null) throw refusal('Choose a day.');
        if (String.isNotBlank(area) && !HISTORY_AREAS.contains(area)) throw refusal('Choose what to show.');
        if (!Schema.SObjectType.Kvell_Change__c.isAccessible()) throw refusal(KvellAnswers.NO_ACCESS);
        List<Kvell_Center__c> all = KvellLocations.all();
        Kvell_Center__c location = String.isBlank(locationId) ? KvellLocations.toOpen(all, null) : KvellLocations.named(all, locationId);
        if (location == null && String.isNotBlank(locationId)) {
            throw refusal('That ' + KvellAnswers.word('location', 'location') + ' isn\'t available. Please reload the page.');
        }
        Id here = location?.Id;
        TimeZone zone = TimeZone.getTimeZone(KvellLocations.zoneOf(location));
        Datetime startAt = midnightIn(zone, onDay);
        Datetime endAt = midnightIn(zone, onDay.addDays(1));
        Set<String> areas = String.isBlank(area) ? HISTORY_AREAS : new Set<String>{ area };
        List<Kvell_Change__c> found = [
            SELECT Id, Label__c, Area__c, Action__c, Undoes__c, From_File__c, CreatedById, CreatedBy.FirstName, CreatedBy.Name, CreatedDate
            FROM Kvell_Change__c
            WHERE Center__c = :here AND CreatedDate >= :startAt AND CreatedDate < :endAt AND Area__c IN :areas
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
            entry.put('from', c.From_File__c);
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
    private static Boolean rowsBusyInTest = false; // lets a test meet another send holding the messages (Apex runs one transaction at a time)

    @TestVisible
    private static Boolean teachersBusyInTest = false; // lets a test meet a teacher an erasure is holding

    @TestVisible
    private static Boolean dailyLimitReachedInTest = false; // lets a test meet the daily email limit without sending 5,000 emails

    private static final String DAILY_LIMIT =
        'Nothing was sent: today\'s Salesforce email limit has been reached. Try again tomorrow, or copy the message.';

    /**
     * Sends messages the admin reviewed (R18, R19; never on its own, D30). Email goes by Salesforce
     * email to the teacher's address, from the org; a Copy message was sent by the admin their own
     * way, so it is only marked sent. Each result is recorded on its message: Sent, or Failed with a
     * reason an admin can act on. All of them are of one location (D126), whose name they go out under
     * and whose history keeps the send. A message already sent is never sent again. Returns the messages
     * as they now are. Salesforce limits how many emails an org sends a day (an edition's own
     * figure); when the batch wouldn't fit, none is sent and each says so (MSG-13).
     * In a center moved over, the location of every one is asked of the access question before anything else, and
     * again once they are held.
     */
    @AuraEnabled
    public static List<Kvell_Message__c> sendMessages(List<Id> messageIds, String label) {
        // Someone who may change no message is told so below, as today.
        if (KvellAccessStore.movedOver() && Schema.SObjectType.Kvell_Message__c.isUpdateable() && !isOpenToSend(messageIds)) {
            throw refusal('Nothing was sent: some of those ' + KvellAnswers.word('messages', 'messages') + ' are no longer available. Please reload the page.');
        }
        if (messageIds == null || messageIds.isEmpty()) throw refusal('Choose a message to send.');
        if (!Schema.SObjectType.Kvell_Message__c.isUpdateable() || !Schema.SObjectType.Kvell_Teacher__c.isAccessible()) {
            throw refusal(KvellAnswers.NO_ACCESS);
        }
        // MSG-12: held until this send is saved, so a second Send at the same moment waits, then reads
        // them as this one left them (sent) and sends nothing twice. A locking read takes no ORDER BY.
        // Another Send still holding them once Salesforce stops waiting is said in Kvell's words, nothing sent.
        Map<Id, Kvell_Message__c> held;
        try {
            if (Test.isRunningTest() && rowsBusyInTest) throw new QueryException('Record Currently Unavailable: the record is being modified by another user.');
            held = new Map<Id, Kvell_Message__c>([
                SELECT Id, Teacher__c, Status__c, Channel__c, Kind__c, Subject__c, Body__c, Teacher__r.Center__c, Teacher__r.Center__r.Name FROM Kvell_Message__c
                WHERE Id IN :messageIds WITH USER_MODE FOR UPDATE
            ]);
        } catch (QueryException e) {
            if (!e.getMessage().contains('Record Currently Unavailable') && !e.getMessage().contains('UNABLE_TO_LOCK_ROW')) throw e;
            throw refusal('Nothing was sent: someone is sending ' + (new Set<Id>(messageIds).size() == 1 ? 'that ' + KvellAnswers.word('message', 'message')
                : 'those ' + KvellAnswers.word('messages', 'messages')) + ' right now. Please reload the page.');
        }
        List<Id> inOrder = new List<Id>(held.keySet());
        inOrder.sort();
        List<Kvell_Message__c> messages = new List<Kvell_Message__c>();
        for (Id id : inOrder) messages.add(held.get(id));
        // MSG-52: one gone, or at a location the admin can't open, is never left out unsaid.
        if (messages.size() != new Set<Id>(messageIds).size()) {
            throw refusal('Nothing was sent: some of those ' + KvellAnswers.word('messages', 'messages') + ' are no longer available. Please reload the page.');
        }
        Set<Id> teacherIds = new Set<Id>();
        Id here = messages.isEmpty() ? null : messages[0].Teacher__r.Center__c;
        for (Kvell_Message__c m : messages) {
            if (m.Teacher__r.Center__c != here) {
                throw refusal('Those ' + KvellAnswers.word('messages', 'messages') + ' are from more than one ' + KvellAnswers.word('location', 'location') + ', so nothing was sent.');
            }
            teacherIds.add(m.Teacher__c);
        }
        // HIST-29: the teachers are held too (a locking read takes no ORDER BY), so a send can't land beside an erasure:
        // one under way finishes first and the send then reads them erased; one still holding them past Salesforce's wait
        // is said in Kvell's words, nothing sent.
        Map<Id, Kvell_Teacher__c> teachers;
        try {
            if (Test.isRunningTest() && teachersBusyInTest) throw new QueryException('UNABLE_TO_LOCK_ROW: unable to obtain exclusive access to this record');
            teachers = new Map<Id, Kvell_Teacher__c>([
                SELECT Id, Email__c, Erased__c FROM Kvell_Teacher__c WHERE Id IN :teacherIds WITH USER_MODE FOR UPDATE
            ]);
        } catch (QueryException e) {
            if (!KvellDoor.isBusy(e)) throw e;
            throw refusal(KvellDoor.busyText('Nothing was sent.'));
        }
        // Moved over, either wait may have been long enough for their access to be taken away, and an email can't be called back.
        if (KvellAccessStore.movedOver() && KvellAccessStore.mayNow(new Map<String, Object>{ 'do' => 'open', 'part' => (String) here }) != 'yes') {
            throw refusal('Nothing was sent: some of those ' + KvellAnswers.word('messages', 'messages') + ' are no longer available. Please reload the page.');
        }
        // DATA-67: nothing goes to a person whose details were erased.
        for (Kvell_Teacher__c t : teachers.values()) {
            if (t.Erased__c) {
                throw refusal('Nothing was sent: ' + (new Set<Id>(messageIds).size() == 1 ? 'that ' : 'a ') + KvellAnswers.word('message', 'message') + ' is for a person whose details were erased.');
            }
        }
        String sender = messages.isEmpty() ? 'Kvell' : messages[0].Teacher__r.Center__r.Name;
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
                failed(m, 'This teacher has no email address.');
                continue;
            }
            if (String.isBlank(m.Body__c)) {
                failed(m, 'This message is empty.');
                continue;
            }
            Messaging.SingleEmailMessage email = new Messaging.SingleEmailMessage();
            email.setToAddresses(new List<String>{ teacher.Email__c });
            // MSG-49: a blank subject is Kvell's own only for its drafts about a change; a message the admin wrote is never called one.
            email.setSubject(String.isNotBlank(m.Subject__c) ? m.Subject__c : (m.Kind__c == 'Written' ? 'A message' : 'A change to your day'));
            email.setPlainTextBody(m.Body__c);
            email.setSenderDisplayName(sender);
            email.setSaveAsActivity(false);
            emails.add(email);
            emailed.add(m);
        }
        // MSG-12: every one already sent or set aside (another admin's Send just now, say): said, not passed over.
        if (changed.isEmpty()) {
            throw refusal('Nothing was sent: ' + (messages.size() == 1 ? 'that ' + KvellAnswers.word('message', 'message') + ' was'
                : 'those ' + KvellAnswers.word('messages', 'messages') + ' were') + ' already sent or set aside. Please reload the page.');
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
                    for (Kvell_Message__c m : emailed) failed(m, 'This email couldn\'t be sent: ' + e.getMessage()
                        + ' Please ask your Salesforce administrator, or copy the message.');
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
            if (!results.isEmpty()) KvellDoor.log(here, label, 'Messages', 'Sent', null, sentRecords(messages, results), null);
        } catch (DmlException e) {
            throw refusal(KvellAnswers.refusedSave(e));
        } catch (SecurityException e) {
            throw refusal(KvellAnswers.NO_ACCESS);
        }
        return changed;
    }

    /** Moved over: whether these are messages, one at least, each at a location the access question opens to whoever is signed in. */
    private static Boolean isOpenToSend(List<Id> messageIds) {
        if (messageIds == null || messageIds.isEmpty()) return false;
        Set<Id> ids = new Set<Id>();
        for (Id given : messageIds) {
            Id message = KvellLocations.idOf(given);
            if (message == null || message.getSObjectType() != Kvell_Message__c.SObjectType) return false;
            ids.add(message);
        }
        Map<Id, Id> found = KvellLocations.of(ids);
        if (found.size() != ids.size()) return false;
        for (Id location : new Set<Id>(found.values())) if (KvellLocations.isRefused(location)) return false;
        return true;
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
        m.Result__c = KvellText.shorten(why, 255);
    }

    /** A refusal the screen can show (KvellAnswers). */
    private static AuraHandledException refusal(String message) {
        return KvellAnswers.refusal(message);
    }
}
