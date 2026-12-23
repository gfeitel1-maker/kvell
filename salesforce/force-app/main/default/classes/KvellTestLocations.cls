/** The locations a test's records belong to (D119). Every name is invented. */
@IsTest
public without sharing class KvellTestLocations {
    public static final Date MONDAY = Date.newInstance(2026, 12, 7);
    public static final List<String> KINDS = new List<String>{
        'Kvell_Age_Group__c', 'Kvell_Room__c', 'Kvell_Teacher__c', 'Kvell_Special_Day__c', 'Kvell_Program__c', 'Kvell_Program_Day__c', 'Kvell_Message_Template__c', 'Kvell_Calendar_Event__c',
        'Kvell_Request__c', 'Kvell_Usual_Block__c', 'Kvell_Absence__c', 'Kvell_Cover__c', 'Kvell_Message__c', 'Kvell_Override__c', 'Kvell_Room_Age_Group__c', 'Kvell_Special_Day_Room__c',
        'Kvell_Day_Change__c', 'Kvell_Meeting__c'
    };
    private static Id mine;

    /** The test's first location, made when it has none yet. */
    public static Id here() {
        if (mine == null) {
            List<Kvell_Center__c> found = [SELECT Id FROM Kvell_Center__c ORDER BY CreatedDate, Id LIMIT 1];
            mine = found.isEmpty() ? add('Example Center', 'America/New_York') : found[0].Id;
        }
        return mine;
    }

    /** Another location, every Kvell admin's. */
    public static Id add(String name, String zone) {
        Id made = forPeopleChosen(name, zone);
        update new Kvell_Center__c(Id = made, Only_People_Chosen__c = false);
        return made;
    }

    /** A location, as it comes: kept to the people chosen when there is another already (ACCESS-44). */
    public static Id forPeopleChosen(String name, String zone) {
        Kvell_Center__c c = new Kvell_Center__c(
            Name = name, Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0),
            Open_Weekdays__c = 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c = zone
        );
        insert c;
        return c.Id;
    }

    /** A day soon that these locations open (three days on, or the Monday after), so no test depends on the day it runs. */
    public static Date openDay() {
        Date day = Date.today().addDays(3);
        while (KvellTimeOffForm.weekday(day) > 5) day = day.addDays(1);
        return day;
    }

    private static Time at(Integer h) {
        return Time.newInstance(h, 0, 0, 0);
    }

    /** One of every kind of record, at this location. */
    public static void fill(Id center) {
        Kvell_Age_Group__c group1 = new Kvell_Age_Group__c(Center__c = center, Name = 'Toddlers', Children_Per_Teacher__c = 4);
        insert group1;
        Kvell_Room__c room = new Kvell_Room__c(Center__c = center, Name = 'Toddlers 1', Active__c = true, Child_Count__c = 8);
        insert room;
        insert new Kvell_Room_Age_Group__c(Room__c = room.Id, Age_Group__c = group1.Id, Unique_Key__c = room.Id + ':' + group1.Id);
        Kvell_Teacher__c ana = new Kvell_Teacher__c(Center__c = center, Name = 'Ana Example', Role__c = 'Lead', Active__c = true, Email__c = 'ana@example.invalid');
        insert ana;
        insert new Kvell_Usual_Block__c(Teacher__c = ana.Id, Kind__c = 'Room', Room__c = room.Id, Weekday__c = 'Monday', Start_Time__c = at(8), End_Time__c = at(12));
        insert new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = MONDAY.addDays(1));
        insert new Kvell_Cover__c(Teacher__c = ana.Id, Room__c = room.Id, Date__c = MONDAY, Start_Time__c = at(13), End_Time__c = at(14));
        insert new Kvell_Override__c(Room__c = room.Id, Date__c = MONDAY, Start_Time__c = at(15), End_Time__c = at(16));
        insert new Kvell_Day_Change__c(Teacher__c = ana.Id, Date__c = MONDAY, Kind__c = 'Break', Start_Time__c = at(10), End_Time__c = at(11));
        insert new Kvell_Meeting__c(Teacher__c = ana.Id, Label__c = 'Staff meeting', Meeting_Key__c = 'm-staff', Weekday__c = 'Monday', Start_Time__c = at(12), End_Time__c = at(13));
        Kvell_Special_Day__c trip = new Kvell_Special_Day__c(Center__c = center, Name = 'Trip', Date__c = MONDAY, Closed__c = true);
        insert trip;
        insert new Kvell_Special_Day_Room__c(Special_Day__c = trip.Id, Room__c = room.Id, Unique_Key__c = trip.Id + ':' + room.Id);
        Kvell_Program__c gym = new Kvell_Program__c(Center__c = center, Name = 'Gym', Active__c = true, Place__c = 'Gym', Start_Time__c = at(9), End_Time__c = at(12), Staff_Needed__c = 1);
        insert gym;
        insert new Kvell_Program_Day__c(Center__c = center, Program__c = gym.Id, Date__c = MONDAY);
        insert new Kvell_Request__c(Center__c = center, Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'New', Text__c = 'Out tomorrow');
        insert new Kvell_Message__c(Teacher__c = ana.Id, Date__c = MONDAY, Status__c = 'Draft', Channel__c = 'Copy', Body__c = 'Hello', Kind__c = 'New');
        insert new Kvell_Message_Template__c(Center__c = center, Name = 'Staff meeting', Kind__c = 'Own', Body__c = 'Meeting today');
        insert new Kvell_Calendar_Event__c(
            Center__c = center, Name = 'Trip', Event_Key__c = 'uid:trip@example.invalid', First_Day__c = MONDAY, Last_Day__c = MONDAY,
            Event_Print__c = 'a1', Dates_Print__c = 'b2'
        );
    }

    /** The location's one record of a kind: its own, or through `parent` (Teacher__r, Room__r, Special_Day__r). */
    public static Id one(String o, Id center) {
        String path = new Set<String>{ 'Kvell_Cover__c', 'Kvell_Usual_Block__c', 'Kvell_Absence__c', 'Kvell_Message__c', 'Kvell_Day_Change__c', 'Kvell_Meeting__c' }.contains(o) ? 'Teacher__r.Center__c'
            : new Set<String>{ 'Kvell_Override__c', 'Kvell_Room_Age_Group__c' }.contains(o) ? 'Room__r.Center__c'
            : o == 'Kvell_Special_Day_Room__c' ? 'Special_Day__r.Center__c' : 'Center__c';
        return Database.query('SELECT Id FROM ' + o + ' WHERE ' + path + ' = :center LIMIT 1').Id;
    }
}
