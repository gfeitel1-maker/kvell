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
            loaded = KvellController.loadCenter(MONDAY, MONDAY.addDays(6), null, null);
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

    private static Map<String, Object> day(Integer i, Date d) {
        return new Map<String, Object>{
            'op' => 'create', 'o' => 'Kvell_Special_Day__c', 'ref' => 'd' + i, 'name' => 'Event ' + i,
            'fields' => new Map<String, Object>{ 'Name' => 'Event ' + i, 'Date__c' => String.valueOf(d), 'Closed__c' => true, 'From_Calendar__c' => '1 e' + i + ' d' + i + ' uid:' + i + '@school.example' }
        };
    }

    private static Map<String, Object> noRooms(Integer i) {
        return new Map<String, Object>{ 'op' => 'links', 'kind' => 'specialDayRooms', 'parent' => '@d' + i, 'wanted' => new List<Object>(), 'name' => 'Event ' + i };
    }

    private static Map<String, Object> eventOf(Integer i, Date d) {
        return new Map<String, Object>{
            'op' => 'create', 'o' => 'Kvell_Calendar_Event__c', 'ref' => 'e' + i, 'name' => 'Event ' + i,
            'fields' => new Map<String, Object>{
                'Name' => 'Event ' + i, 'Event_Key__c' => 'uid:' + i + '@school.example', 'First_Day__c' => String.valueOf(d),
                'Last_Day__c' => String.valueOf(d), 'Event_Print__c' => 'e' + i, 'Dates_Print__c' => 'd' + i
            }
        };
    }

    /** How many queries and saves one change took. */
    private static List<Integer> used(Integer queries, Integer saves) {
        return new List<Integer>{ Limits.getQueries() - queries, Limits.getDmlStatements() - saves };
    }

    // SETUP-153 SETUP-155 HIST-2 HIST-9
    @IsTest
    static void aWholeSchoolCalendarAndAReimportOfItStayWithinOneSaveAndAreUndoneAsOne() {
        Integer n = 120;
        Date start = Date.newInstance(2026, 9, 8);
        User dana = admin();
        System.runAs(dana) {
            List<Object> steps = new List<Object>();
            for (Integer i = 0; i < n; i++) {
                steps.add(day(i, start.addDays(i * 2)));
                steps.add(noRooms(i));
            }
            for (Integer i = 0; i < n; i++) steps.add(eventOf(i, start.addDays(i * 2)));
            Integer queries = Limits.getQueries();
            Integer saves = Limits.getDmlStatements();
            Map<String, Object> first = send(change('Added ' + n + ' days to the calendar', steps));
            List<Integer> cost = used(queries, saves);
            Assert.areEqual(true, first.get('ok'), String.valueOf(first));
            Assert.isTrue(cost[0] <= 28 && cost[1] <= 8, 'one change of ' + n + ' events: ' + cost);
            Assert.areEqual(n, [SELECT COUNT() FROM Kvell_Special_Day__c]);
            Assert.areEqual(n, [SELECT COUNT() FROM Kvell_Calendar_Event__c]);

            // Imported again: half the events moved a day later, their days replaced and their records changed.
            Map<String, Id> ids = (Map<String, Id>) JSON.deserialize(JSON.serialize(first.get('ids')), Map<String, Id>.class);
            List<Object> again = new List<Object>();
            for (Integer i = 0; i < n / 2; i++) {
                again.add(new Map<String, Object>{ 'op' => 'delete', 'o' => 'Kvell_Special_Day__c', 'id' => ids.get('d' + i), 'name' => 'Event ' + i });
            }
            for (Integer i = 0; i < n / 2; i++) {
                again.add(day(i, start.addDays(i * 2 + 1)));
                again.add(noRooms(i));
            }
            for (Integer i = 0; i < n / 2; i++) {
                again.add(new Map<String, Object>{
                    'op' => 'update', 'o' => 'Kvell_Calendar_Event__c', 'id' => ids.get('e' + i), 'name' => 'Event ' + i,
                    'fields' => new Map<String, Object>{ 'First_Day__c' => String.valueOf(start.addDays(i * 2 + 1)), 'Last_Day__c' => String.valueOf(start.addDays(i * 2 + 1)), 'Dates_Print__c' => 'm' + i }
                });
            }
            queries = Limits.getQueries();
            saves = Limits.getDmlStatements();
            Map<String, Object> applied = send(change('Applied ' + (n / 2) + ' changes to the calendar', again));
            cost = used(queries, saves);
            Assert.areEqual(true, applied.get('ok'), String.valueOf(applied));
            Assert.isTrue(cost[0] <= 26 && cost[1] <= 8, 'one re-import of ' + (n / 2) + ' changed events: ' + cost);
            Assert.areEqual(n / 2, [SELECT COUNT() FROM Kvell_Calendar_Event__c WHERE Dates_Print__c LIKE 'm%']);
            Assert.areEqual(n / 2, [SELECT COUNT() FROM Kvell_Special_Day__c WHERE Id NOT IN :ids.values()]);
            Assert.areEqual(n, [SELECT COUNT() FROM Kvell_Special_Day__c]);

            // Undone as one: the days as they were, the records too.
            queries = Limits.getQueries();
            saves = Limits.getDmlStatements();
            Map<String, Object> undone = send(new Map<String, Object>{ 'undo' => applied.get('entryId') });
            cost = used(queries, saves);
            Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
            Assert.isTrue(cost[0] <= 26 && cost[1] <= 8, 'its undo: ' + cost);
            Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Calendar_Event__c WHERE Dates_Print__c LIKE 'm%']);
            Assert.areEqual(n, [SELECT COUNT() FROM Kvell_Special_Day__c]);
            Assert.areEqual(start, [SELECT Date__c FROM Kvell_Special_Day__c WHERE Name = 'Event 0'].Date__c);
        }
    }
}
