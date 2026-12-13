/**
 * Tests for the records of the school calendar's events (D158, SETUP-155): one per event per school
 * year, saved with the days a file added through Kvell's door (KvellController.applyChange), read with
 * the location and undone as one. Every record here is invented. They run in Kvell's org
 * (salesforce/skills/deploy-to-org). The comment above each test names the protocol statements it proves.
 */
@IsTest
private class KvellCalendarEventTest {
    private static final Date MONDAY = Date.newInstance(2026, 12, 7);
    private static final Date WINTER = Date.newInstance(2026, 12, 21);

    private static User admin() {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvce', Email = 'kvell.calendar@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = 'Dana',
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.calendar.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            PermissionSet kvell = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'];
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = kvell.Id);
        }
        return u;
    }

    @TestSetup
    static void makeCenter() {
        KvellTestLocations.here();
    }

    private static Map<String, Object> send(Map<String, Object> change) {
        return KvellController.applyChange(JSON.serialize(change));
    }

    private static Map<String, Object> change(String label, List<Object> steps) {
        String seen = JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '');
        return new Map<String, Object>{ 'label' => label, 'area' => 'Setup', 'action' => 'Added', 'seen' => seen, 'steps' => steps };
    }

    private static Map<String, Object> event(String op, String ref, Id id, Date first, Date last) {
        Map<String, Object> step = new Map<String, Object>{
            'op' => op, 'o' => 'Kvell_Calendar_Event__c', 'name' => 'Winter break',
            'fields' => new Map<String, Object>{
                'Name' => 'Winter break', 'Event_Key__c' => 'uid:a@school.example', 'First_Day__c' => String.valueOf(first),
                'Last_Day__c' => String.valueOf(last), 'Event_Print__c' => 'e1', 'Dates_Print__c' => 'd1'
            }
        };
        if (ref != null) step.put('ref', ref);
        if (id != null) step.put('id', id);
        return step;
    }

    // SETUP-155 SETUP-153 HIST-9
    @IsTest
    static void aFilesEventsAreSavedWithItsDaysOnePerSchoolYearReadWithTheLocationAndUndoneAsOne() {
        Map<String, Object> made;
        Map<String, Object> nextYear;
        Map<String, Object> loaded;
        Map<String, Object> undone;
        System.runAs(admin()) {
            made = send(change('Added 1 day', new List<Object>{
                new Map<String, Object>{
                    'op' => 'create', 'o' => 'Kvell_Special_Day__c', 'ref' => 'r0', 'name' => 'Winter break',
                    'fields' => new Map<String, Object>{ 'Name' => 'Winter break', 'Date__c' => String.valueOf(WINTER), 'Closed__c' => true, 'From_Calendar__c' => '1 e1 d1 uid:a@school.example' }
                },
                event('create', 'r1', null, WINTER, WINTER)
            }));
            // The same event (one UID) a school year later: a record of its own.
            nextYear = send(change('Added 1 day', new List<Object>{ event('create', 'r0', null, WINTER.addYears(1), WINTER.addYears(1)) }));
            loaded = KvellController.loadCenter(MONDAY, MONDAY.addDays(6), null);
        }
        Assert.areEqual(true, made.get('ok'), String.valueOf(made));
        Assert.areEqual(true, nextYear.get('ok'), String.valueOf(nextYear));
        List<SObject> events = ((Map<String, List<SObject>>) loaded.get('records')).get('calendarEvents');
        Assert.areEqual(2, events.size());
        Assert.areEqual(WINTER, events[0].get('First_Day__c'));
        Assert.areEqual('uid:a@school.example', events[1].get('Event_Key__c'));
        Assert.areEqual(KvellTestLocations.here(), [SELECT Center__c FROM Kvell_Calendar_Event__c WHERE Id = :events[0].Id].Center__c);
        Id first = events[0].Id;
        System.runAs(admin()) {
            Map<String, Object> changed = send(change('Applied 1 change', new List<Object>{ event('update', null, first, WINTER, WINTER.addDays(2)) }));
            Assert.areEqual(true, changed.get('ok'), String.valueOf(changed));
            undone = send(new Map<String, Object>{ 'undo' => changed.get('entryId') });
        }
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Assert.areEqual(WINTER, [SELECT Last_Day__c FROM Kvell_Calendar_Event__c WHERE Id = :first].Last_Day__c, 'Undo puts it back as it was');
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Calendar_Event__c]);
    }
}
