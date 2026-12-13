/**
 * Tests for the center's message wording and its ready-made messages (D116), and messages the admin
 * writes, through Kvell's door (KvellController.applyChange) and its loader. Every record here is
 * invented. They run in Kvell's org (salesforce/skills/deploy-to-org). The comment above each test names the
 * protocol statements it proves.
 */
@IsTest
private class KvellMessageWordingTest {
    private static final Date MONDAY = Date.newInstance(2026, 12, 7);

    /** An admin with Kvell's permission set, or (no first name) someone without it. */
    private static User admin(String firstName) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvmw', Email = 'kvell.wording@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = firstName,
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.wording.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            if (firstName != null) {
                PermissionSet kvell = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'];
                insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = kvell.Id);
            }
        }
        return u;
    }

    @TestSetup
    static void makeCenter() {
        insert new Kvell_Center__c(
            Name = 'Test Center', Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0),
            Open_Weekdays__c = 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c = 'America/New_York'
        );
        insert new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Ana Example', Role__c = 'Lead', Active__c = true, Email__c = 'ana@example.invalid'),
            new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Ben Sample', Role__c = 'Assistant', Active__c = true)
        };
    }

    private static String fresh() {
        return JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '');
    }

    private static Map<String, Object> send(Map<String, Object> change) {
        return KvellController.applyChange(JSON.serialize(change));
    }

    private static Map<String, Object> change(String label, String action, Map<String, Object> step) {
        return new Map<String, Object>{ 'label' => label, 'area' => 'Messages', 'action' => action, 'seen' => fresh(), 'steps' => new List<Object>{ step } };
    }

    private static Map<String, Object> staffMeeting() {
        return change('Added a ready-made message, Staff meeting', 'Added', new Map<String, Object>{
            'op' => 'create', 'o' => 'Kvell_Message_Template__c', 'ref' => 'r0', 'name' => 'Staff meeting',
            'fields' => new Map<String, Object>{
                'Name' => 'Staff meeting', 'Kind__c' => 'Own', 'Subject__c' => 'Staff meeting on {Day}',
                'Body__c' => 'Hi {First name}, we meet at {Meeting time}.', 'Fields__c' => 'Meeting time'
            }
        });
    }

    // MSG-46 ACCESS-39 HIST-20
    @IsTest
    static void aReadyMadeMessageIsTheCentersAnyAdminChangesOrRemovesItThroughTheDoorAndUndoBringsItBack() {
        User dana = admin('Dana');
        User jordan = admin('Jordan');
        Map<String, Object> made;
        System.runAs(dana) {
            made = send(staffMeeting());
        }
        Assert.areEqual(true, made.get('ok'), String.valueOf(made));
        Kvell_Message_Template__c t = [SELECT Id, Name, Kind__c, Subject__c, Body__c, Fields__c FROM Kvell_Message_Template__c];
        Assert.areEqual('Own', t.Kind__c);
        Assert.areEqual('Meeting time', t.Fields__c);
        Kvell_Change__c entry = [SELECT Label__c, Area__c, Action__c FROM Kvell_Change__c WHERE Id = :(Id) made.get('entryId')];
        Assert.areEqual('Added a ready-made message, Staff meeting', entry.Label__c);
        Assert.areEqual('Messages', entry.Area__c);
        // Another admin changes Dana's, then removes it (two admins, D93): the center's, not one admin's.
        Map<String, Object> changed;
        Map<String, Object> removed;
        Map<String, Object> undone;
        System.runAs(jordan) {
            changed = send(change('Changed the ready-made message Staff meeting', 'Changed', new Map<String, Object>{
                'op' => 'update', 'o' => 'Kvell_Message_Template__c', 'id' => t.Id, 'name' => 'Staff meeting',
                'fields' => new Map<String, Object>{ 'Subject__c' => 'Meeting {Day}' }
            }));
            removed = send(change('Removed the ready-made message Staff meeting', 'Removed', new Map<String, Object>{
                'op' => 'delete', 'o' => 'Kvell_Message_Template__c', 'id' => t.Id, 'name' => 'Staff meeting'
            }));
        }
        Assert.areEqual(true, changed.get('ok'), String.valueOf(changed));
        Assert.areEqual(true, removed.get('ok'), String.valueOf(removed));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Message_Template__c]);
        System.runAs(jordan) {
            undone = send(new Map<String, Object>{ 'undo' => removed.get('entryId') });
        }
        Assert.areEqual(true, undone.get('ok'), String.valueOf(undone));
        Kvell_Message_Template__c back = [SELECT Name, Kind__c, Subject__c, Fields__c FROM Kvell_Message_Template__c];
        Assert.areEqual('Meeting {Day}', back.Subject__c, 'Undo brings it back as it was when removed');
        Assert.areEqual('Meeting time', back.Fields__c);
    }

    // MSG-44 MSG-45 DATA-38
    @IsTest
    static void theWordingOfKvellsDraftsIsMadeChangedAndPutBackThroughTheDoorAndLoadedWithTheCenter() {
        User dana = admin('Dana');
        Map<String, Object> made;
        Map<String, Object> putBack;
        Map<String, Object> loaded;
        System.runAs(dana) {
            made = send(change('Changed the wording of messages about a change', 'Added', new Map<String, Object>{
                'op' => 'create', 'o' => 'Kvell_Message_Template__c', 'ref' => 'r0', 'name' => 'A change',
                'fields' => new Map<String, Object>{ 'Name' => 'A change', 'Kind__c' => 'Change', 'Subject__c' => '{Day}', 'Body__c' => 'Hello {First name}\n{What changed}' }
            }));
            loaded = KvellController.loadCenter(MONDAY, MONDAY.addDays(6), null, null);
            putBack = send(change('Put back Kvell\'s wording for messages about a change', 'Removed', new Map<String, Object>{
                'op' => 'delete', 'o' => 'Kvell_Message_Template__c', 'id' => made.get('ids') == null ? null : ((Map<String, Object>) made.get('ids')).get('r0'), 'name' => 'A change'
            }));
        }
        Assert.areEqual(true, made.get('ok'), String.valueOf(made));
        List<SObject> templates = ((Map<String, List<SObject>>) loaded.get('records')).get('messageTemplates');
        Assert.areEqual(1, templates.size());
        Assert.areEqual('Change', templates[0].get('Kind__c'));
        Assert.areEqual('Hello {First name}\n{What changed}', templates[0].get('Body__c'));
        Assert.areEqual(true, putBack.get('ok'), String.valueOf(putBack));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Message_Template__c], 'Kvell\'s wording is used again');
    }

    // MSG-49 DATA-38
    @IsTest
    static void messagesWrittenToTeachersAreDraftsOfTheirOwnKindAboutADayOrNoneAndAreLoadedAsDrafts() {
        User dana = admin('Dana');
        List<Kvell_Teacher__c> teachers = [SELECT Id, Name FROM Kvell_Teacher__c ORDER BY Name];
        List<Object> steps = new List<Object>();
        Integer i = 0;
        for (Kvell_Teacher__c t : teachers) {
            steps.add(new Map<String, Object>{
                'op' => 'create', 'o' => 'Kvell_Message__c', 'ref' => 'r' + i++, 'name' => 'the message to ' + t.Name,
                'fields' => new Map<String, Object>{
                    'Teacher__c' => t.Id, 'Date__c' => null, 'Status__c' => 'Draft', 'Kind__c' => 'Written', 'Channel__c' => 'Copy',
                    'Subject__c' => 'Contact sheet', 'Body__c' => 'Hi ' + t.Name.split(' ')[0] + ', please update your contact sheet.',
                    'Kvell_Text__c' => 'Hi', 'Edited__c' => false, 'Changed_Since_Edit__c' => false
                }
            });
        }
        Map<String, Object> written;
        Map<String, Object> loaded;
        System.runAs(dana) {
            written = send(new Map<String, Object>{ 'label' => 'Wrote 2 messages', 'area' => 'Messages', 'action' => 'Added', 'seen' => fresh(), 'steps' => steps });
            loaded = KvellController.loadCenter(MONDAY, MONDAY.addDays(6), null, null);
        }
        Assert.areEqual(true, written.get('ok'), String.valueOf(written));
        List<SObject> messages = ((Map<String, List<SObject>>) loaded.get('records')).get('messages');
        Assert.areEqual(2, messages.size(), 'every draft is loaded, whatever its date or none (MSG-11)');
        for (SObject m : messages) {
            Assert.areEqual(null, m.get('Date__c'));
            Assert.areEqual('Written', m.get('Kind__c'));
            Assert.areEqual('Draft', m.get('Status__c'));
        }
        Assert.areEqual('Wrote 2 messages', [SELECT Label__c FROM Kvell_Change__c WHERE Id = :(Id) written.get('entryId')].Label__c);
    }

    // ACCESS-39 ACCESS-5
    @IsTest
    static void someoneWithoutKvellAdminCanNotAddWording() {
        User nobody = admin(null);
        Map<String, Object> refused;
        System.runAs(nobody) {
            refused = send(staffMeeting());
        }
        Assert.areEqual(false, refused.get('ok'));
        Assert.areEqual('refused', refused.get('kind'));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Message_Template__c]);
    }
}
