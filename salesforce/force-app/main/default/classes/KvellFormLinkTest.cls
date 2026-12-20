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

    // FORM-26
    @IsTest
    static void anAdminReadsTheLinkOrNoneSet() {
        User admin = person(true);
        Id here = KvellTestLocations.here();
        KvellFormLink.siteForTest = SITE;
        Map<String, Object> none = asPerson(admin, false, here);
        Assert.areEqual(new Map<String, Object>{ 'location' => here, 'state' => 'none', 'link' => null, 'message' => null }, none);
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
        System.runAs(new User(Id = UserInfo.getUserId())) {
            update new User(Id = admin.Id, IsActive = false);
        }
        Boolean refused = false;
        try {
            asPerson(admin, false, here);
        } catch (AuraHandledException e) {
            refused = true;
        }
        Assert.isTrue(refused, 'no longer active');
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
}
