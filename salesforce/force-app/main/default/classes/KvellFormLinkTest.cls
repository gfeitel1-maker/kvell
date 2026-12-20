/**
 * Tests for Setup's form link (KvellFormLink, D245). Every person, address and key here is made up. The
 * comment above each test names the protocol statements it proves (docs/protocol/form.md).
 */
@IsTest
private class KvellFormLinkTest {
    private static final String SITE = 'https://made-up-center.example.invalid/timeoff';
    private static final String OLD_KEY = 'madeUpFormKeyForTests_0123456789abcdef';

    /** A person with Kvell Admin when kvell is true, made before any Kvell record (MIXED_DML). */
    private static User person(Boolean kvell) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvlink', Email = 'kvell.link@example.invalid', EmailEncodingKey = 'UTF-8', LastName = 'Example',
            LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US', ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.link.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            if (kvell) insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'].Id);
        }
        return u;
    }

    private static Map<String, Object> asPerson(User u, Boolean replace, String location) {
        Map<String, Object> got;
        System.runAs(u) {
            got = replace ? KvellFormLink.replaceLink(location) : KvellFormLink.readLink(location);
        }
        return got;
    }

    // FORM-26 FORM-29
    @IsTest
    static void anAdminReadsTheLinkOrNoneSet() {
        User admin = person(true);
        Id here = KvellTestLocations.here();
        KvellFormLink.siteForTest = SITE;
        Map<String, Object> none = asPerson(admin, false, here);
        Assert.areEqual(new Map<String, Object>{ 'location' => here, 'state' => 'none', 'link' => null, 'message' => null }, none);
        // FORM-29: with no form site, that is said whether or not there is a key.
        KvellFormLink.siteForTest = null;
        Assert.areEqual(new Map<String, Object>{ 'location' => here, 'state' => 'noSite', 'link' => null, 'message' => null }, asPerson(admin, false, here), 'no key and no site: the site is said');
        KvellFormLink.siteForTest = SITE;
        insert new Kvell_Form_Link__c(Name = 'Here', Location__c = here, Key__c = OLD_KEY);
        Assert.areEqual(SITE + '?key=' + OLD_KEY, asPerson(admin, false, here).get('link'));
        Assert.areEqual('set', asPerson(admin, false, here).get('state'));
        KvellFormLink.siteForTest = null;
        Assert.areEqual('noSite', asPerson(admin, false, here).get('state'), 'a key, but no form site to give an address for');
        Assert.isNull(asPerson(admin, false, here).get('link'));
    }

    // FORM-26 FORM-27
    @IsTest
    static void onlyAnActiveKvellAdminWhoCanOpenTheLocationMayReadOrReplaceIt() {
        User stranger = person(false);
        User admin = person(true);
        Id here = KvellTestLocations.here();
        insert new Kvell_Form_Link__c(Name = 'Here', Location__c = here, Key__c = OLD_KEY);
        for (Boolean replace : new List<Boolean>{ false, true }) {
            for (List<Object> who : new List<List<Object>>{ new List<Object>{ stranger, (String) here }, new List<Object>{ admin, 'not-a-location' } }) {
                Boolean refused = false;
                try {
                    asPerson((User) who[0], replace, (String) who[1]);
                } catch (AuraHandledException e) {
                    refused = true;
                }
                Assert.isTrue(refused, 'refused: ' + replace + ' ' + who[1]);
            }
        }
        Assert.areEqual(OLD_KEY, Kvell_Form_Link__c.getInstance('Here').Key__c, 'nothing replaced');
        // Salesforce can't run a test as an inactive user, so the check allowed() makes is asserted directly:
        // once deactivated, the admin is no longer among Kvell's admins, which is what refuses them.
        Assert.isTrue(KvellAccess.holders(KvellAccess.ADMIN_SET).contains(admin.Id), 'active admin counts');
        System.runAs(new User(Id = UserInfo.getUserId())) {
            update new User(Id = admin.Id, IsActive = false);
        }
        Assert.isFalse(KvellAccess.holders(KvellAccess.ADMIN_SET).contains(admin.Id), 'no longer active: not an admin, so refused');
    }

    // FORM-27 FORM-25
    @IsTest
    static void replacingMakesANewKeyTheOldLinkStopsAndTheHistorySaysSo() {
        User admin = person(true);
        Id here = KvellTestLocations.here();
        KvellFormLink.siteForTest = SITE;
        insert new List<Kvell_Form_Link__c>{
            new Kvell_Form_Link__c(Name = 'Here', Location__c = here, Key__c = OLD_KEY),
            new Kvell_Form_Link__c(Name = 'Here too', Location__c = here, Key__c = OLD_KEY + 'x')
        };
        Map<String, Object> got = asPerson(admin, true, here);
        Assert.areEqual('set', got.get('state'));
        String link = (String) got.get('link');
        String key = link.substringAfter('?key=');
        Assert.isTrue(link.startsWith(SITE + '?key='), link);
        Assert.isTrue(key.length() >= 32 && Pattern.matches('[A-Za-z0-9_-]+', key), key);
        Assert.areNotEqual(OLD_KEY, key);
        Assert.areEqual(1, Kvell_Form_Link__c.getAll().size(), 'one line for the location; the other old key is gone too');
        Assert.areEqual(key, Kvell_Form_Link__c.getAll().values()[0].Key__c);
        Assert.areEqual(link, asPerson(admin, false, here).get('link'), 'read back the same');
        Assert.areNotEqual(key, ((String) asPerson(admin, true, here).get('link')).substringAfter('?key='), 'a new key each time');
        // The old link stops at once: the form answers it as not turned on (FORM-25).
        Assert.areEqual('closed', KvellTimeOffForm.send('ana@example.invalid', 'sick', String.valueOf(Date.today().addDays(3)), '', true, null, null, '', '', 9000, OLD_KEY).outcome);
        List<Kvell_Change__c> history = [SELECT Label__c, Area__c, Action__c, Records__c, Center__c FROM Kvell_Change__c WHERE Label__c = :KvellFormLink.REPLACED];
        Assert.areEqual(2, history.size(), 'each replacing kept in the location\'s history');
        Assert.areEqual(here, history[0].Center__c);
        Assert.areEqual('Setup', history[0].Area__c);
        for (Kvell_Change__c c : history) Assert.isFalse(c.Records__c.contains(key) || c.Records__c.contains(OLD_KEY), 'the history holds no key');
    }

    // FORM-27
    @IsTest
    static void aLocationWithNoLineGetsOne() {
        User admin = person(true);
        Id here = KvellTestLocations.here();
        KvellFormLink.siteForTest = SITE;
        Assert.areEqual('set', asPerson(admin, true, here).get('state'));
        Kvell_Form_Link__c made = Kvell_Form_Link__c.getAll().values()[0];
        Assert.areEqual(String.valueOf(here), made.Location__c);
        Assert.isTrue(KvellFormLink.newKey().length() >= 43);
    }

    // FORM-26 FORM-27 ACCESS-42
    @IsTest
    static void aLocationKeptFromTheAdminIsRefusedAndItsKeyStays() {
        User admin = person(true);
        KvellTestLocations.here();
        Id elsewhere;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            // Owned by someone else, kept to the people chosen, and nobody chosen: no share for the admin.
            elsewhere = KvellTestLocations.forPeopleChosen('Elsewhere Example', 'America/New_York');
            update new Kvell_Center__c(Id = elsewhere, Only_People_Chosen__c = true);
            delete [SELECT Id FROM Kvell_Center__Share WHERE ParentId = :elsewhere AND RowCause != 'Owner'];
        }
        insert new Kvell_Form_Link__c(Name = 'Elsewhere', Location__c = elsewhere, Key__c = OLD_KEY);
        System.runAs(admin) {
            Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Center__c WHERE Id = :elsewhere WITH USER_MODE],
                'Salesforce doesn\'t keep locations private here yet: deploy salesforce/skills/private-locations, step 2, first');
        }
        for (Boolean replace : new List<Boolean>{ false, true }) {
            Boolean refused = false;
            try {
                asPerson(admin, replace, elsewhere);
            } catch (AuraHandledException e) {
                refused = true;
            }
            Assert.isTrue(refused, 'refused: ' + (replace ? 'replace' : 'read'));
        }
        Assert.areEqual(OLD_KEY, Kvell_Form_Link__c.getInstance('Elsewhere').Key__c, 'the key stays');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c WHERE Label__c = :KvellFormLink.REPLACED]);
    }

    // FORM-27
    @IsTest
    static void aFailedReplacingChangesNothingAndLogsNoKey() {
        User admin = person(true);
        Id here = KvellTestLocations.here();
        // Two lines, so the failure comes after one is removed and the other is saved with the new key.
        insert new List<Kvell_Form_Link__c>{
            new Kvell_Form_Link__c(Name = 'Here', Location__c = here, Key__c = OLD_KEY),
            new Kvell_Form_Link__c(Name = 'Here too', Location__c = here, Key__c = OLD_KEY + 'x')
        };
        KvellFormLink.siteForTest = SITE;
        KvellFormLink.failForTest = true;
        // As the screen calls it: an answer, never a throw, so the support log's line is kept.
        Map<String, Object> got = asPerson(admin, true, here);
        String message = (String) got.get('message');
        Assert.isTrue(message.startsWith('The form link wasn\'t replaced. Please try again. For support: '), message);
        Assert.areEqual('set', got.get('state'));
        Assert.areEqual(SITE + '?key=' + OLD_KEY, got.get('link'), 'the link as it still is');
        String code = message.substringAfter('For support: ').removeEnd('.');
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Support_Log__c WHERE Code__c = :code], 'the code has its line behind it');
        Assert.areEqual(OLD_KEY, Kvell_Form_Link__c.getInstance('Here').Key__c, 'nothing replaced');
        Assert.isNotNull(Kvell_Form_Link__c.getInstance('Here too'), 'the removed line is back');
        Assert.areEqual(OLD_KEY + 'x', Kvell_Form_Link__c.getInstance('Here too').Key__c);
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Form_Link__c], 'both lines, as they were');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c WHERE Label__c = :KvellFormLink.REPLACED], 'nothing in the history');
        List<Kvell_Support_Log__c> logged = [SELECT Detail__c FROM Kvell_Support_Log__c WHERE Where__c = :KvellFormLink.REPLACED];
        Assert.areEqual(1, logged.size());
        Assert.isTrue(logged[0].Detail__c.contains('Saving the teacher form link failed: System.DmlException'), logged[0].Detail__c);
        Assert.isFalse(logged[0].Detail__c.contains('duplicate value'), 'none of Salesforce\'s words, which may hold the key');
        Assert.isFalse(Pattern.compile('[A-Za-z0-9_-]{43}').matcher(logged[0].Detail__c).find(), 'no key');
    }

    // FORM-27 HIST-8
    @IsTest
    static void undoingAReplacingIsRefusedCleanly() {
        User admin = person(true);
        Id here = KvellTestLocations.here();
        KvellFormLink.siteForTest = SITE;
        String key = ((String) asPerson(admin, true, here).get('link')).substringAfter('?key=');
        Id entry = [SELECT Id FROM Kvell_Change__c WHERE Label__c = :KvellFormLink.REPLACED].Id;
        Map<String, Object> undone;
        System.runAs(admin) {
            undone = KvellController.applyChange(JSON.serialize(new Map<String, Object>{ 'undo' => entry }));
        }
        Assert.areEqual('refused', undone.get('kind'), String.valueOf(undone));
        Assert.areEqual('That change can\'t be undone.', undone.get('message'));
        Assert.areEqual(key, Kvell_Form_Link__c.getAll().values()[0].Key__c, 'the new key stays');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c WHERE Undoes__c = :entry], 'nothing recorded as undone');
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Change__c], 'nothing else written');
    }

    // FORM-26 FORM-27 ACCESS-1
    @IsTest
    static void someoneWithNoKvellAccessIsRefusedInPlainWords() {
        User nobody = person(false);
        Id here = KvellTestLocations.here();
        for (Boolean replace : new List<Boolean>{ false, true }) {
            String said = null;
            try {
                asPerson(nobody, replace, here);
            } catch (AuraHandledException e) {
                said = e.getMessage();
            }
            Assert.areEqual('That location isn\'t available. Please reload the page.', said, replace ? 'replace' : 'read');
        }
        Assert.areEqual(0, Kvell_Form_Link__c.getAll().size(), 'nothing made');
    }
}
