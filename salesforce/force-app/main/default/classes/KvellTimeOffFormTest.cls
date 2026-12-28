/**
 * Tests for the teacher's time-off form (KvellTimeOffForm). Every record and address here is
 * invented. The comment above each test names the protocol statements it proves
 * (docs/protocol/form.md, docs/protocol/access.md).
 *
 * A site's guest user can't be made in a test, so the "guest" here is a user on the Minimum Access
 * profile holding only a permission set built from the same grants as the shipped Kvell Time Off
 * Form set (salesforce/metadata.test.js checks the two lists match). What a test user can't show is
 * guest sharing: guests see no Kvell record because a location, and so everything that belongs to it,
 * is private to outsiders (docs/SECURITY.md).
 */
@IsTest
private class KvellTimeOffFormTest {
    // The fields the guest may fill, the same list as Kvell_Time_Off_Form.permissionset-meta.xml.
    private static final List<String> FORM_FIELDS = new List<String>{
        'From__c', 'Kind__c', 'Start_Date__c', 'End_Date__c', 'Start_Time__c', 'End_Time__c', 'Text__c'
    };
    private static final Integer HUMAN_MS = 9000;
    // FORM-25: the location's private link, made up here (never a real one).
    private static final String LINK_NAME = 'Test location';
    private static final String FORM_KEY = 'madeUpFormKeyForTests_0123456789abcdef';
    private static final String NEW_KEY = 'aNewMadeUpKeyAfterRotation_0123456789';
    // The time zone of the form's user here. The form judges dates by that user's today (Date.today()),
    // which isn't the test runner's after midnight in one zone and before it in the other.
    private static final String FORM_ZONE = 'America/New_York';

    /** A user with only the form's grants: read and create on requests, those fields, nothing else. */
    private static User guest() {
        return guest(FORM_FIELDS);
    }

    /** The same, granting only the given fields. */
    private static User guest(List<String> formFields) {
        User u = minimumUser();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            // Named and labelled anew each time: a test may make more than one guest.
            String mark = Crypto.getRandomInteger().toString().replace('-', 'n');
            PermissionSet form = new PermissionSet(Name = 'Kvell_Form_Test_' + mark, Label = 'Kvell form test ' + mark);
            insert form;
            // Salesforce makes reading a kind of record depend on reading the kind it belongs to (a request, its location).
            insert new ObjectPermissions(ParentId = form.Id, SobjectType = 'Kvell_Center__c', PermissionsRead = true);
            insert new ObjectPermissions(ParentId = form.Id, SobjectType = 'Kvell_Request__c', PermissionsRead = true, PermissionsCreate = true);
            List<FieldPermissions> fields = new List<FieldPermissions>();
            for (String f : formFields) {
                fields.add(new FieldPermissions(ParentId = form.Id, SobjectType = 'Kvell_Request__c', Field = 'Kvell_Request__c.' + f,
                    PermissionsRead = true, PermissionsEdit = true));
            }
            insert fields;
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = form.Id);
        }
        return u;
    }

    /** A user with no Kvell access at all: the form not turned on. */
    private static User minimumUser() {
        List<Profile> profiles = [SELECT Id FROM Profile WHERE Name = 'Minimum Access - Salesforce' LIMIT 1];
        if (profiles.isEmpty()) profiles = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvform', Email = 'kvell.form@example.invalid', EmailEncodingKey = 'UTF-8',
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = profiles[0].Id, TimeZoneSidKey = FORM_ZONE,
            Username = 'kvell.form.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
        }
        return u;
    }

    /** Today as the form sees it: in its user's time zone, whatever the runner's. */
    private static Date today() {
        return Date.valueOf(Datetime.now().format('yyyy-MM-dd', FORM_ZONE));
    }

    private static String day(Integer fromToday) {
        return String.valueOf(today().addDays(fromToday));
    }

    /** A whole-day sick request in a week's time from this address, sent at a person's pace. */
    private static KvellTimeOffForm.Answer sendAs(User u, String email) {
        return sendAs(u, email, 'sick', day(7), '', true, null, null, 'Doctor visit', '', HUMAN_MS);
    }

    private static KvellTimeOffForm.Answer sendAs(User u, String email, String kind, String firstDay, String lastDay, Boolean wholeDay,
            String startTime, String endTime, String note, String extra, Integer elapsedMs) {
        KvellTimeOffForm.Answer answer;
        System.runAs(u) {
            answer = KvellTimeOffForm.send(email, kind, firstDay, lastDay, wholeDay, startTime, endTime, note, extra, elapsedMs, FORM_KEY);
        }
        return answer;
    }

    /** A whole-day sick request sent by the link with this key (FORM-25). */
    private static KvellTimeOffForm.Answer sendWith(User u, String key) {
        KvellTimeOffForm.Answer answer;
        System.runAs(u) {
            answer = KvellTimeOffForm.send('ana@example.invalid', 'sick', day(7), '', true, null, null, 'Doctor visit', '', HUMAN_MS, key);
        }
        return answer;
    }

    private static List<Kvell_Request__c> saved() {
        return [
            SELECT Source__c, Status__c, From__c, Kind__c, Teacher__c, Start_Date__c, End_Date__c, Start_Time__c, End_Time__c, Text__c
            FROM Kvell_Request__c ORDER BY CreatedDate, Id
        ];
    }

    @TestSetup
    static void makeTeachers() {
        insert new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Ana Example', Role__c = 'Lead', Active__c = true, Email__c = 'ana@example.invalid'),
            new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Old Example', Role__c = 'Lead', Active__c = false, Email__c = 'old@example.invalid'),
            new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Twin One', Role__c = 'Assistant', Active__c = true, Email__c = 'shared@example.invalid'),
            new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Twin Two', Role__c = 'Assistant', Active__c = true, Email__c = 'shared@example.invalid')
        };
        // FORM-25: the location's private link.
        insert new Kvell_Form_Link__c(Name = LINK_NAME, Location__c = KvellTestLocations.here(), Key__c = FORM_KEY);
        // Open every day, so the tests below send for any day of the week they run on; FORM-23's own tests close some.
        update new Kvell_Center__c(Id = KvellTestLocations.here(), Open_Weekdays__c = 'Monday;Tuesday;Wednesday;Thursday;Friday;Saturday;Sunday');
    }

    // FORM-3 FORM-6
    @IsTest
    static void savesOneNewFormRequestLinkedToTheActiveTeacher() {
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c WHERE Name = 'Ana Example'];
        KvellTimeOffForm.Answer answer = sendAs(guest(), '  Ana@Example.invalid ', 'vacation', day(10), day(12), false, '13:00', '15:30', 'Family trip', '', HUMAN_MS);
        Assert.areEqual('sent', answer.outcome);
        List<Kvell_Request__c> requests = saved();
        Assert.areEqual(1, requests.size());
        Kvell_Request__c r = requests[0];
        Assert.areEqual('Form', r.Source__c);
        Assert.areEqual('New', r.Status__c);
        Assert.areEqual('ana@example.invalid', r.From__c, 'the address is kept trimmed and in lower case');
        Assert.areEqual(ana.Id, r.Teacher__c);
        Assert.areEqual('Vacation', r.Kind__c);
        Assert.areEqual(today().addDays(10), r.Start_Date__c);
        Assert.areEqual(today().addDays(12), r.End_Date__c);
        Assert.areEqual(Time.newInstance(13, 0, 0, 0), r.Start_Time__c);
        Assert.areEqual(Time.newInstance(15, 30, 0, 0), r.End_Time__c);
        Assert.areEqual('Family trip', r.Text__c);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Absence__c], 'nothing becomes an absence until an admin accepts it');
    }

    // FORM-6 DATA-68
    @IsTest
    static void someoneWhoHasNotStartedYetIsMatchedAsATeacherWhoHasNotLeft() {
        User u = guest();
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c WHERE Name = 'Ana Example'];
        ana.First_Day__c = today().addDays(30);
        // After a user is made, Kvell's records go in as another transaction would (MIXED_DML).
        System.runAs(new User(Id = UserInfo.getUserId())) {
            update ana;
        }
        Assert.areEqual('sent', sendAs(u, 'ana@example.invalid').outcome);
        List<Kvell_Request__c> requests = saved();
        Assert.areEqual(1, requests.size());
        Assert.areEqual(ana.Id, requests[0].Teacher__c, 'linked: only someone who has left goes unmatched');
    }

    // FORM-5 FORM-6
    @IsTest
    static void anUnknownInactiveOrSharedAddressStillSavesUnmatchedAndHearsTheSameThanks() {
        User u = guest();
        String known = JSON.serialize(sendAs(u, 'ana@example.invalid'));
        for (String email : new List<String>{ 'nobody@example.invalid', 'old@example.invalid', 'shared@example.invalid' }) {
            Assert.areEqual(known, JSON.serialize(sendAs(u, email)), email + ' must get exactly the answer a teacher gets');
        }
        List<Kvell_Request__c> requests = saved();
        Assert.areEqual(4, requests.size());
        Assert.isNotNull(requests[0].Teacher__c);
        for (Integer i = 1; i < 4; i++) {
            Assert.isNull(requests[i].Teacher__c, requests[i].From__c + ' is saved with no teacher, so Time off shows it unmatched');
            Assert.areEqual('Form', requests[i].Source__c);
        }
        Map<String, Object> told = (Map<String, Object>) JSON.deserializeUntyped(known);
        Assert.areEqual(new Set<String>{ 'outcome', 'errors', 'message' }, told.keySet(),
            'the answer carries an outcome, field errors and a refusal\'s words (FORM-23), nothing read from the org');
        Assert.isNull(told.get('message'), 'a request that goes has no refusal\'s words');
    }

    // FORM-4
    @IsTest
    static void checksEveryFieldOnTheServerAndSavesNothingWhenOneIsWrong() {
        User u = guest();
        Map<String, String> e = sendAs(u, '', 'holiday', '', '', true, null, null, null, '', HUMAN_MS).errors;
        Assert.areEqual(new Set<String>{ 'email', 'kind', 'firstDay' }, e.keySet());
        Assert.areEqual('Enter your email address.', e.get('email'));
        Assert.areEqual('Enter the first day off.', e.get('firstDay'));

        Assert.areEqual('check', sendAs(u, 'not an email', 'sick', day(1), '', true, null, null, null, '', HUMAN_MS).outcome);
        Assert.isTrue(sendAs(u, 'a@b', 'sick', day(1), '', true, null, null, null, '', HUMAN_MS).errors.containsKey('email'));
        Assert.isTrue(sendAs(u, 'x'.repeat(250) + '@example.invalid', 'sick', day(1), '', true, null, null, null, '', HUMAN_MS).errors.containsKey('email'), 'over 254 characters');
        Assert.isTrue(sendAs(u, 'a@example.invalid', 'sick', '2026-02-30', '', true, null, null, null, '', HUMAN_MS).errors.containsKey('firstDay'), 'not a real date');
        Assert.isTrue(sendAs(u, 'a@example.invalid', 'sick', day(-8), '', true, null, null, null, '', HUMAN_MS).errors.containsKey('firstDay'), 'more than a week ago');
        Assert.isTrue(sendAs(u, 'a@example.invalid', 'sick', day(367), '', true, null, null, null, '', HUMAN_MS).errors.containsKey('firstDay'), 'more than a year ahead');
        Assert.areEqual('The last day can\'t be before the first day.', sendAs(u, 'a@example.invalid', 'sick', day(5), day(4), true, null, null, null, '', HUMAN_MS).errors.get('lastDay'));
        Assert.isTrue(sendAs(u, 'a@example.invalid', 'sick', day(5), 'soon', true, null, null, null, '', HUMAN_MS).errors.containsKey('lastDay'));
        Assert.isTrue(sendAs(u, 'a@example.invalid', 'sick', day(1), day(62), true, null, null, null, '', HUMAN_MS).errors.containsKey('lastDay'), 'more than 60 days at a time');
        Assert.isTrue(sendAs(u, 'a@example.invalid', 'sick', day(1), '', false, '09:00', null, null, '', HUMAN_MS).errors.containsKey('times'), 'one time only');
        Assert.isTrue(sendAs(u, 'a@example.invalid', 'sick', day(1), '', false, '09:02', '10:00', null, '', HUMAN_MS).errors.containsKey('times'), 'off a 5-minute mark');
        Assert.isTrue(sendAs(u, 'a@example.invalid', 'sick', day(1), '', null, '25:00', '10:00', null, '', HUMAN_MS).errors.containsKey('times'), 'not a time');
        Assert.areEqual('The end time must be after the start time.', sendAs(u, 'a@example.invalid', 'sick', day(1), '', false, '10:00', '10:00', null, '', HUMAN_MS).errors.get('times'));
        Assert.isTrue(sendAs(u, 'a@example.invalid', 'other', day(1), '', true, null, null, 'n'.repeat(1001), '', HUMAN_MS).errors.containsKey('note'));
        Assert.areEqual(0, saved().size(), 'nothing is saved while any field is wrong');

        Assert.areEqual('sent', sendAs(u, 'a@example.invalid', 'OTHER', day(-7), day(53), true, '09:02', 'x', 'n'.repeat(1000) + '\u0007', '', HUMAN_MS).outcome,
            'the edges are allowed, times are ignored for a whole day, and control characters are dropped');
        Kvell_Request__c r = saved()[0];
        Assert.areEqual('Other', r.Kind__c);
        Assert.isNull(r.Start_Time__c);
        Assert.areEqual(1000, r.Text__c.length());
        Assert.areEqual('sent', sendAs(u, 'b@example.invalid', 'sick', day(1), '', false, '08:00:00.000', '09:55', '   ', '', HUMAN_MS).outcome);
        Assert.isNull(saved()[1].Text__c, 'an empty note is saved as no note');
        Assert.isNull(saved()[1].End_Date__c, 'an empty last day means the first day only');
        // SHOW-178 FORM-4: counted as the page and Salesforce count, an emoji as two.
        String seedling = '\uD83C\uDF31';
        Assert.isTrue(sendAs(u, 'c@example.invalid', 'sick', day(1), '', true, null, null, seedling.repeat(501), '', HUMAN_MS).errors.containsKey('note'), '501 emoji are too many');
        Assert.areEqual('sent', sendAs(u, 'c@example.invalid', 'sick', day(1), '', true, null, null, seedling.repeat(500), '', HUMAN_MS).outcome, '500 emoji are 1000 characters');
        Assert.areEqual(seedling.repeat(500), saved()[2].Text__c);
    }

    // FORM-7
    @IsTest
    static void aFilledHiddenFieldIsThankedAndDropped() {
        KvellTimeOffForm.Answer answer = sendAs(guest(), 'ana@example.invalid', 'sick', day(1), '', true, null, null, null, 'http://spam.example.invalid', HUMAN_MS);
        Assert.areEqual('sent', answer.outcome);
        Assert.isTrue(answer.errors.isEmpty());
        Assert.areEqual(0, saved().size());
    }

    // FORM-8
    @IsTest
    static void aFormSentFasterThanAPersonCanIsThankedAndDropped() {
        User u = guest();
        Assert.areEqual('sent', sendAs(u, 'ana@example.invalid', 'sick', day(1), '', true, null, null, null, '', 2999).outcome);
        Assert.areEqual('sent', sendAs(u, 'ana@example.invalid', 'sick', day(1), '', true, null, null, null, null, null).outcome);
        Assert.areEqual(0, saved().size());
        Assert.areEqual('sent', sendAs(u, 'ana@example.invalid', 'sick', day(1), '', true, null, null, null, null, 3000).outcome);
        Assert.areEqual(1, saved().size(), 'three seconds is enough');
    }

    // FORM-9
    @IsTest
    static void anAddressMaySendThreeRequestsADay() {
        User u = guest();
        for (Integer i = 0; i < 3; i++) Assert.areEqual('sent', sendAs(u, 'ana@example.invalid').outcome);
        Assert.areEqual('tooMany', sendAs(u, 'ANA@example.invalid').outcome, 'the same address in other letters');
        Assert.areEqual('sent', sendAs(u, 'nobody@example.invalid').outcome, 'another address is not held back');
        Assert.areEqual(4, saved().size());
        for (Kvell_Request__c r : [SELECT Id FROM Kvell_Request__c WHERE From__c = 'ana@example.invalid']) {
            // Two days back: 24 hours back is still today for an hour on the day the clocks go back.
            Test.setCreatedDate(r.Id, Datetime.now().addDays(-2));
        }
        Assert.areEqual('sent', sendAs(u, 'ana@example.invalid').outcome, 'an earlier day\'s requests don\'t count');
    }

    // FORM-10
    @IsTest
    static void theCenterTakesFiftyFormRequestsADay() {
        List<Kvell_Request__c> earlier = new List<Kvell_Request__c>();
        for (Integer i = 0; i < 50; i++) {
            earlier.add(new Kvell_Request__c(Center__c = KvellTestLocations.here(), Source__c = 'Form', Status__c = 'New', From__c = 'sender' + i + '@example.invalid'));
        }
        earlier.add(new Kvell_Request__c(Center__c = KvellTestLocations.here(), Source__c = 'Paste', Status__c = 'New', From__c = 'pasted@example.invalid'));
        insert earlier;
        Assert.areEqual('full', sendAs(guest(), 'ana@example.invalid').outcome);
        Assert.areEqual(51, saved().size());
    }

    // FORM-25
    @IsTest
    static void onlyTheLocationsOwnKeyReachesTheFormAndANewKeyReplacesTheOld() {
        User u = guest();
        List<String> wrong = new List<String>{
            null, '', 'short', FORM_KEY.left(FORM_KEY.length() - 1), FORM_KEY + 'x', FORM_KEY.toUpperCase(), ' ' + FORM_KEY, KvellTestLocations.here()
        };
        for (String key : wrong) {
            KvellTimeOffForm.Answer answer = sendWith(u, key);
            Assert.areEqual('closed', answer.outcome, 'as a form not turned on: ' + key);
            Assert.isNull(answer.message, 'nothing said of the center');
        }
        Assert.areEqual(0, saved().size());
        Assert.areEqual('sent', sendWith(u, FORM_KEY).outcome);
        // Replaced in Setup, the old link stops at once and the new one works.
        Kvell_Form_Link__c link = Kvell_Form_Link__c.getInstance(LINK_NAME);
        link.Key__c = NEW_KEY;
        update link;
        Assert.areEqual('closed', sendWith(u, FORM_KEY).outcome, 'the old link');
        Assert.areEqual('sent', sendWith(u, NEW_KEY).outcome, 'the new link');
        // A key too short to be secret opens nothing, even when it is the one kept.
        link.Key__c = 'abc';
        update link;
        Assert.areEqual('closed', sendWith(u, 'abc').outcome);
        // A key two entries share opens neither.
        link.Key__c = NEW_KEY;
        update link;
        Id other = KvellTestLocations.one('Kvell_Teacher__c', KvellTestLocations.here()); // any other Id: not a location
        insert new Kvell_Form_Link__c(Name = 'Another', Location__c = KvellTestLocations.here(), Key__c = NEW_KEY);
        Assert.areEqual('sent', sendWith(u, NEW_KEY).outcome, 'two entries for the same location still name one');
        update new Kvell_Form_Link__c(Id = Kvell_Form_Link__c.getInstance('Another').Id, Location__c = other);
        Assert.areEqual('closed', sendWith(u, NEW_KEY).outcome, 'shared with another entry, it names no one location');
        Kvell_Support_Log__c line = [SELECT Where__c, Detail__c FROM Kvell_Support_Log__c WHERE Where__c = :KvellTimeOffForm.SHARED_WHERE];
        Assert.isTrue(line.Detail__c.startsWith('Two locations share this form key'), 'said plainly');
        Assert.isFalse(line.Detail__c.contains(NEW_KEY) || line.Detail__c.contains(String.valueOf(other)) || line.Detail__c.contains('ana@'), 'no key, location or anything sent');
        Assert.areEqual(3, saved().size());
    }

    // FORM-25
    @IsTest
    static void keysAreComparedWholeEveryCharacterEveryTime() {
        Assert.isTrue(KvellTimeOffForm.same('abc', 'abc'));
        Assert.isFalse(KvellTimeOffForm.same('abc', 'abd'));
        Assert.isFalse(KvellTimeOffForm.same('xbc', 'abc'));
        Assert.isFalse(KvellTimeOffForm.same('abc', 'abcd'));
        Assert.isFalse(KvellTimeOffForm.same('', 'a'));
        Assert.isTrue(KvellTimeOffForm.KEY_MIN >= 32);
    }

    // FORM-25
    @IsTest
    static void thePageOpensOnlyByItsLinkAndAsksSearchEnginesNotToListIt() {
        System.runAs(guest()) {
            for (String key : new List<String>{ FORM_KEY, null, 'wrong', NEW_KEY }) {
                PageReference page = Page.KvellTimeOff;
                if (key != null) page.getParameters().put('key', key);
                Test.setCurrentPage(page);
                KvellTimeOffForm controller = new KvellTimeOffForm();
                PageReference went = controller.open();
                Assert.areEqual('noindex, nofollow', page.getHeaders().get('X-Robots-Tag'), 'every answer: ' + key);
                Assert.areEqual('no-referrer', page.getHeaders().get('Referrer-Policy'), 'the key is in the address: ' + key);
                Assert.isNull(went, 'never a redirect, whatever the link: ' + key);
                Assert.areEqual(key == FORM_KEY, controller.known, 'the form only by the location\'s own link, nothing at all otherwise: ' + key);
            }
        }
    }

    // FORM-25 ACCESS-28
    @IsTest
    static void theGuestCanNotReadWhereTheKeysAreKept() {
        System.runAs(guest()) {
            Assert.isFalse(Schema.SObjectType.Kvell_Form_Link__c.isAccessible(), 'the setting holding the keys');
            Boolean refused = false;
            try {
                Database.query('SELECT Key__c FROM Kvell_Form_Link__c LIMIT 1', AccessLevel.USER_MODE);
            } catch (QueryException e) {
                refused = true;
            }
            Assert.isTrue(refused, 'the guest must not read the keys');
        }
    }

    // ACCESS-29
    @IsTest
    static void withoutTheFormsPermissionSetNothingIsSaved() {
        Assert.areEqual('closed', sendAs(minimumUser(), 'ana@example.invalid').outcome);
        Assert.areEqual(0, saved().size());
    }

    // FORM-24 FORM-12
    @IsTest
    static void aLocationThatTurnedTheFormOffTakesNothingAndAnswersAsAFormNotTurnedOn() {
        update new Kvell_Center__c(Id = KvellTestLocations.here(), Form_Off__c = true);
        KvellTimeOffForm.Answer answer = sendAs(guest(), 'ana@example.invalid');
        Assert.areEqual('closed', answer.outcome, 'as a form not turned on');
        Assert.isNull(answer.message, 'nothing said of the center');
        Assert.areEqual(0, saved().size());
        update new Kvell_Center__c(Id = KvellTestLocations.here(), Form_Off__c = false);
        Assert.areEqual('sent', sendAs(guest(), 'ana@example.invalid').outcome, 'on again, taken');
    }

    // ACCESS-29
    @IsTest
    static void aGuestMissingAnyFieldTheFormFillsSavesNothing() {
        List<String> fewer = FORM_FIELDS.clone();
        fewer.remove(fewer.indexOf('Text__c'));
        Assert.areEqual('closed', sendAs(guest(fewer), 'ana@example.invalid').outcome);
        Assert.areEqual(0, saved().size());
    }

    // ACCESS-28 ACCESS-30
    @IsTest
    static void theGuestCanReadChangeOrDeleteNothing() {
        User u = guest();
        sendAs(u, 'ana@example.invalid');
        List<String> objects = new List<String>{
            'Kvell_Teacher__c', 'Kvell_Room__c', 'Kvell_Age_Group__c', 'Kvell_Absence__c', 'Kvell_Cover__c',
            'Kvell_Usual_Block__c', 'Kvell_Message__c', 'Kvell_Special_Day__c', 'Kvell_Daily_Count__c', 'Kvell_Room_Age_Group__c',
            'Kvell_Special_Day_Room__c'
        };
        System.runAs(u) {
            for (String api : objects) {
                Boolean refused = false;
                try {
                    Database.query('SELECT Id FROM ' + api + ' LIMIT 1', AccessLevel.USER_MODE);
                } catch (QueryException e) {
                    refused = true;
                }
                Assert.isTrue(refused, 'the guest must not read ' + api);
                Assert.isFalse(Schema.getGlobalDescribe().get(api).getDescribe().isAccessible(), api);
            }
            // The kind of record a location is can be read, as Salesforce requires; which location there is can't (its
            // sharing to outsiders is private, salesforce/metadata.test.js), nor its words, channels or Kvell's address.
            Assert.isFalse(Schema.SObjectType.Kvell_Center__c.isCreateable() || Schema.SObjectType.Kvell_Center__c.isUpdateable() || Schema.SObjectType.Kvell_Center__c.isDeletable());
            Assert.isFalse(Schema.SObjectType.Kvell_Center__c.fields.Words__c.isAccessible() || Schema.SObjectType.Kvell_Center__c.fields.Kvell_Email__c.isAccessible());
            Schema.DescribeSObjectResult requests = Kvell_Request__c.SObjectType.getDescribe();
            Assert.isTrue(requests.isCreateable());
            Assert.isFalse(requests.isUpdateable(), 'the guest can\'t change a request');
            Assert.isFalse(requests.isDeletable(), 'the guest can\'t delete a request');
            Assert.isFalse(Schema.SObjectType.Kvell_Request__c.fields.Teacher__c.isAccessible(), 'the guest can\'t see who a request is from');
            Assert.isFalse(Schema.SObjectType.Kvell_Request__c.fields.Checked__c.isAccessible());
        }
    }

    // FORM-4
    @IsTest
    static void readsDatesAndTimesStrictly() {
        Assert.areEqual(Date.newInstance(2028, 2, 29), KvellTimeOffForm.toDay('2028-02-29'));
        Assert.isNull(KvellTimeOffForm.toDay('2027-02-29'));
        Assert.isNull(KvellTimeOffForm.toDay('2027-13-01'));
        Assert.isNull(KvellTimeOffForm.toDay('2027-00-10'));
        Assert.isNull(KvellTimeOffForm.toDay('12/07/2026'));
        Assert.isNull(KvellTimeOffForm.toDay(null));
        Assert.areEqual(Time.newInstance(7, 5, 0, 0), KvellTimeOffForm.toTime('07:05'));
        Assert.isNull(KvellTimeOffForm.toTime('7:05'));
        Assert.isNull(KvellTimeOffForm.toTime('07:05:30'));
        Assert.isNull(KvellTimeOffForm.toTime(null));
    }

    /** FORM-23: a day the center marks, closed or taking no new time off, for the whole center. */
    private static Kvell_Special_Day__c mark(String label, Date day, Boolean closed, Boolean noNew) {
        Kvell_Special_Day__c d = new Kvell_Special_Day__c(Center__c = KvellTestLocations.here(), Name = label, Date__c = day, Closed__c = closed, No_New_Time_Off__c = noNew);
        insert d;
        return d;
    }

    private static String weekdayName(Date day) {
        return new List<String>{ 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday' }[KvellTimeOffForm.weekday(day) - 1];
    }

    // FORM-23 R47 R34: every day asked for is closed (a weekday it never opens, a closed day); one open day among them is taken.
    @IsTest
    static void refusesWhenEveryDayIsClosed() {
        Date first = today().addDays(7);
        update new Kvell_Center__c(Id = KvellTestLocations.here(), Open_Weekdays__c = weekdayName(first.addDays(2)));
        mark('Staff day', first.addDays(2), true, false);
        KvellTimeOffForm.Answer answer = sendAs(guest(), 'ana@example.invalid', 'vacation', day(7), day(9), true, null, null, '', '', HUMAN_MS);
        Assert.areEqual('refused', answer.outcome);
        Assert.areEqual('We\'re closed that day.', answer.message);
        Assert.areEqual(0, saved().size());
        update new Kvell_Center__c(Id = KvellTestLocations.here(), Open_Weekdays__c = weekdayName(first.addDays(1)));
        Assert.areEqual('sent', sendAs(guest(), 'ana@example.invalid', 'vacation', day(7), day(9), true, null, null, '', '', HUMAN_MS).outcome);
    }

    // FORM-23 R47 D204 R23: a no-new-time-off day among the days asked for, repeats and days taken off it included; sick time is taken.
    @IsTest
    static void refusesANoNewTimeOffDayButNotSickTime() {
        Kvell_Special_Day__c d = mark('Inspection', today().addDays(1), false, true);
        d.Repeat_Until__c = today().addDays(30);
        update d;
        KvellTimeOffForm.Answer answer = sendAs(guest(), 'ana@example.invalid', 'vacation', day(7), day(9), true, null, null, '', '', HUMAN_MS);
        Assert.areEqual('refused', answer.outcome);
        Assert.areEqual('We\'re not taking new time-off requests for that day. Please contact the office.', answer.message);
        Assert.areEqual('sent', sendAs(guest(), 'ana@example.invalid', 'sick', day(8), null, true, null, null, '', '', HUMAN_MS).outcome);
        d.Skipped_Dates__c = day(8);
        update d;
        Assert.areEqual('sent', sendAs(guest(), 'ana@example.invalid', 'other', day(7), day(9), true, null, null, '', '', HUMAN_MS).outcome);
        Assert.areEqual(2, saved().size());
    }

    // FORM-23 R47 D197: less notice than the center needs, in its words, counted on its clock to the time asked for; never for sick time.
    @IsTest
    static void refusesTooLittleNoticeButNotSickTime() {
        update new Kvell_Center__c(Id = KvellTestLocations.here(), Notice_Needed__c = 48, Form_Words__c = '  Please call Robin.  ', Time_Zone__c = FORM_ZONE);
        // 9:00 or 10:00 in the morning there, whichever daylight saving makes it.
        KvellTimeOffForm.nowForTest = Datetime.newInstanceGmt(today(), Time.newInstance(14, 0, 0, 0));
        KvellTimeOffForm.Answer answer = sendAs(guest(), 'ana@example.invalid', 'vacation', day(1), null, false, '13:00', '15:00', '', '', HUMAN_MS);
        Assert.areEqual('refused', answer.outcome);
        Assert.areEqual('That\'s less notice than we need. Please call Robin.', answer.message);
        Assert.areEqual('sent', sendAs(guest(), 'ana@example.invalid', 'sick', day(1), null, false, '13:00', '15:00', '', '', HUMAN_MS).outcome);
        Assert.areEqual('sent', sendAs(guest(), 'ana@example.invalid', 'vacation', day(3), null, true, null, null, '', '', HUMAN_MS).outcome);
        // No notice set: nothing to refuse.
        update new Kvell_Center__c(Id = KvellTestLocations.here(), Notice_Needed__c = null);
        Assert.areEqual('sent', sendAs(guest(), 'ana@example.invalid', 'other', day(1), null, true, null, null, '', '', HUMAN_MS).outcome);
    }

    // R34 R23: the weekday and repeat sums the refusal uses.
    @IsTest
    static void readsWeekdaysAndRepeats() {
        Assert.areEqual(1, KvellTimeOffForm.weekday(Date.newInstance(2026, 12, 7)));
        Assert.areEqual(7, KvellTimeOffForm.weekday(Date.newInstance(2026, 12, 13)));
        Assert.areEqual(new Set<Integer>{ 1, 2, 3, 4, 5 }, KvellTimeOffForm.openWeekdays(null));
        Assert.areEqual(new Set<Integer>{ 6, 7 }, KvellTimeOffForm.openWeekdays('Saturday; Sunday;Someday'));
        Kvell_Special_Day__c d = new Kvell_Special_Day__c(Date__c = Date.newInstance(2026, 12, 7), Repeat_Until__c = Date.newInstance(2026, 12, 21), Skipped_Dates__c = '2026-12-14');
        Assert.isTrue(KvellTimeOffForm.occurs(d, Date.newInstance(2026, 12, 7)));
        Assert.isFalse(KvellTimeOffForm.occurs(d, Date.newInstance(2026, 12, 14)));
        Assert.isTrue(KvellTimeOffForm.occurs(d, Date.newInstance(2026, 12, 21)));
        Assert.isFalse(KvellTimeOffForm.occurs(d, Date.newInstance(2026, 12, 22)));
        Assert.isFalse(KvellTimeOffForm.occurs(d, Date.newInstance(2026, 12, 28)));
    }
}
