/**
 * KvellAnswers: the answers the door, the connector and the screens' Apex share. The door's and the
 * connector's own tests prove the answers reach the screen and the connector (KvellDoorTest,
 * KvellApiTest); these prove the answers themselves. Every name is invented.
 */
@IsTest
private class KvellAnswersTest {
    private static final String CODE = '[34679ACDEFGHJKMNPQRTUVWXY]{3}-[34679ACDEFGHJKMNPQRTUVWXY]{3}';

    private static User admin(String firstName) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvan', Email = 'kvell.answers@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = firstName,
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.answers.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        // Users and permission sets are setup records: saved in a runAs of their own.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert u;
            if (firstName != null) {
                PermissionSet kvell = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'];
                insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = kvell.Id);
            }
        }
        return u;
    }

    private static void center(String words) {
        insert new Kvell_Center__c(
            Name = 'Test Center', Open_Time__c = Time.newInstance(7, 0, 0, 0), Close_Time__c = Time.newInstance(18, 0, 0, 0),
            Open_Weekdays__c = 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c = 'America/New_York', Words__c = words
        );
    }

    // HIST-10
    @IsTest
    static void aProblemIsKeptUnderASixCharacterCodeAtMostFiftyAnHourAndTheCodeIsAlwaysGiven() {
        User dana = admin('Dana');
        String first;
        String last;
        System.runAs(dana) {
            first = KvellAnswers.supportCode('Changed Toddlers 1', new NullPointerException());
            for (Integer i = 1; i < KvellAnswers.LOGS_PER_HOUR; i++) KvellAnswers.supportCode('Again', new NullPointerException());
            last = KvellAnswers.supportCode('One too many', new NullPointerException());
        }
        Assert.isTrue(Pattern.matches(CODE, first), first);
        Assert.isTrue(Pattern.matches(CODE, last), last);
        Kvell_Support_Log__c log = [SELECT Where__c, Detail__c, CreatedById FROM Kvell_Support_Log__c WHERE Code__c = :first];
        Assert.areEqual('Changed Toddlers 1', log.Where__c);
        Assert.isTrue(log.Detail__c.startsWith('System.NullPointerException'), log.Detail__c);
        Assert.areEqual(dana.Id, log.CreatedById);
        Assert.areEqual(50, [SELECT COUNT() FROM Kvell_Support_Log__c], 'the 51st in an hour is not kept');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Support_Log__c WHERE Code__c = :last]);
    }

    // HIST-10
    @IsTest
    static void theLogKeepsOnlyTheKindOfProblemAndWhereNeverItsMessageOrTrace() {
        User dana = admin('Dana');
        String code;
        String sent;
        System.runAs(dana) {
            try {
                throw new DmlException('Ana Example typed: my private note');
            } catch (Exception e) {
                code = KvellAnswers.supportCode('Changed Toddlers 1', e);
            }
            sent = KvellAnswers.supportLine('Suspicious mail', 'Kvell\'s own words', 50);
        }
        Kvell_Support_Log__c log = [SELECT Where__c, Detail__c FROM Kvell_Support_Log__c WHERE Code__c = :code];
        Assert.areEqual('Changed Toddlers 1', log.Where__c);
        Assert.isTrue(Pattern.matches('System\\.DmlException( at (Class|Trigger)\\.[A-Za-z0-9_.]+: line \\d+, column \\d+)?', log.Detail__c), log.Detail__c);
        Assert.isFalse(log.Detail__c.contains('Ana') || log.Detail__c.contains('private') || log.Detail__c.contains('\n'), 'no message, no trace: ' + log.Detail__c);
        Assert.areEqual('Kvell\'s own words', [SELECT Detail__c FROM Kvell_Support_Log__c WHERE Code__c = :sent].Detail__c);
    }

    // API-16 HIST-10
    @IsTest
    static void aProblemSaysWhatDidntHappenAndEndsWithItsCode() {
        User dana = admin('Dana');
        Map<String, Object> answer;
        System.runAs(dana) {
            answer = KvellAnswers.problem('Reading center', new NullPointerException(), 'Something went wrong, and nothing was changed.');
        }
        String code = (String) answer.get('code');
        Assert.isTrue(Pattern.matches(KvellAnswersTest.CODE, code), code);
        Assert.areEqual(new Set<String>{ 'ok', 'kind', 'code', 'message' }, answer.keySet());
        Assert.areEqual(false, answer.get('ok'));
        Assert.areEqual('problem', answer.get('kind'));
        Assert.areEqual(
            'Something went wrong, and nothing was changed. Please try again. For support: ' + code + '.',
            answer.get('message')
        );
    }

    // ACCESS-5
    @IsTest
    static void someoneWithoutAccessIsToldToAskForKvellAdminAndARefusalKeepsItsWords() {
        Assert.areEqual(new Map<String, Object>{ 'ok' => false, 'kind' => 'refused', 'message' => KvellAnswers.NO_ACCESS }, KvellAnswers.refused(KvellAnswers.NO_ACCESS));
        Assert.areEqual('You don\'t have access to Kvell. Ask your Salesforce administrator for the Kvell Admin permission set.', KvellAnswers.NO_ACCESS);
        Assert.isTrue(KvellAnswers.isAccess(new System.NoAccessException()));
        Assert.isTrue(KvellAnswers.isAccess(new QueryException('No access to entity')));
        Assert.isTrue(KvellAnswers.isAccess(new QueryException('sObject type \'Kvell_Center__c\' is not supported.')));
        Assert.isFalse(KvellAnswers.isAccess(new QueryException('List has no rows for assignment')));
        Assert.isFalse(KvellAnswers.isAccess(new NullPointerException()));
        Assert.areEqual('Choose a day.', KvellAnswers.refusal('Choose a day.').getMessage());
    }

    @IsTest
    static void theCentersWordsAreReadFromItsRecordAndWordsSentOnlyFillIn() {
        center('{"cover":"swap","break":"  rest  ","room":""}');
        User dana = admin('Dana');
        System.runAs(dana) {
            KvellAnswers.wordsSent(new Map<String, Object>{ 'cover' => 'sent cover', 'planning' => 'prep', 'absent' => 7 });
            Assert.areEqual('swap', KvellAnswers.word('cover', 'cover'), 'the center record wins');
            Assert.areEqual('rest', KvellAnswers.word('break', 'break'));
            Assert.areEqual('prep', KvellAnswers.word('planning', 'planning time'), 'a term the center has no word for');
            Assert.areEqual('room', KvellAnswers.word('room', 'room'), 'a blank word is Kvell\'s own');
            Assert.areEqual('absent', KvellAnswers.word('absent', 'absent'), 'a word that isn\'t text is Kvell\'s own');
        }
    }

    // KIND-13
    @IsTest
    static void aPluralIsMadeFromTheCentersSingularAndAWordTakesItsArticle() {
        center('{"teacher":"coach","room":"family","location":"campus","locations":"sites"}');
        User dana = admin('Dana');
        System.runAs(dana) {
            KvellAnswers.wordsSent(new Map<String, Object>{ 'teachers' => 'sent teachers', 'message' => 'note', 'program' => 'activity', 'ageGroup' => 'unit' });
            Assert.areEqual('coaches', KvellAnswers.word('teachers', 'teachers'), 'the center record\'s singular before a plural sent');
            Assert.areEqual('families', KvellAnswers.word('rooms', 'rooms'));
            Assert.areEqual('sites', KvellAnswers.word('locations', 'locations'), 'a plural typed is said as typed');
            Assert.areEqual('notes', KvellAnswers.word('messages', 'messages'), 'a sent singular too');
            Assert.areEqual('a coach', KvellAnswers.aWord('teacher', 'teacher'));
            Assert.areEqual('an activity', KvellAnswers.aWord('program', 'special program'));
            Assert.areEqual('a unit', KvellAnswers.aWord('ageGroup', 'age group'));
            Assert.areEqual('Families', KvellAnswers.capital(KvellAnswers.word('rooms', 'rooms')));
        }
    }

    @IsTest
    static void unreadableWordsAreKvellsOwn() {
        center('not words');
        User dana = admin('Dana');
        System.runAs(dana) {
            Assert.areEqual('cover', KvellAnswers.word('cover', 'cover'));
        }
    }

    // ACCESS-5
    @IsTest
    static void someoneWhoCantReadTheCenterMeetsSalesforcesRefusalAnsweredAsNoAccess() {
        center('{"cover":"swap"}');
        User outsider = admin(null);
        Exception met;
        System.runAs(outsider) {
            try {
                KvellAnswers.word('cover', 'cover');
            } catch (Exception e) {
                met = e;
            }
        }
        Assert.isNotNull(met, 'the center\'s words are read as the person');
        Assert.isTrue(KvellAnswers.isAccess(met), met.getTypeName() + ': ' + met.getMessage());
    }
}
