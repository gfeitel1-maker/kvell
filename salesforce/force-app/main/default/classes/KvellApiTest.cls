/**
 * Tests for Kvell's connector door (KvellApi): the screens' reads and one door over REST, as the
 * signed-in admin, with ask-first enforced by Kvell. Every record here is invented. They run in
 * Kvell's org (salesforce/skills/deploy-to-org). The comment above each test names the statements it proves.
 */
@IsTest
private class KvellApiTest {
    private static final Date MONDAY = Date.newInstance(2026, 12, 7);

    /** An admin with only Kvell's permission set, or with none (firstName null). */
    private static User admin(String firstName) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvap', Email = 'kvell.api@example.invalid', EmailEncodingKey = 'UTF-8', FirstName = firstName,
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.api.' + Crypto.getRandomInteger() + '@example.invalid'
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
            Open_Weekdays__c = 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c = 'America/New_York',
            Words__c = '{"absence":"time away","absences":"times away"}'
        );
        insert new Kvell_Room__c(Center__c = KvellTestLocations.here(), Name = 'Infants 3', Active__c = true, Child_Count__c = 6);
        Kvell_Teacher__c ana = new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Ana Example', Role__c = 'Lead', Active__c = true);
        Kvell_Teacher__c avery = new Kvell_Teacher__c(Center__c = KvellTestLocations.here(), Name = 'Avery Example', Role__c = 'Float', Active__c = true);
        insert new List<Kvell_Teacher__c>{ ana, avery };
        insert new Kvell_Absence__c(Teacher__c = ana.Id, Date__c = MONDAY, Reason__c = 'Private reason 7731');
        insert new Kvell_Request__c(Center__c = KvellTestLocations.here(), Teacher__c = ana.Id, Source__c = 'Paste', Status__c = 'New', Kind__c = 'Sick', Text__c = 'Private words 4410', Start_Date__c = MONDAY);
        insert new List<Kvell_Message__c>{
            new Kvell_Message__c(Teacher__c = ana.Id, Date__c = MONDAY, Status__c = 'Draft', Channel__c = 'Copy', Body__c = 'Hi Ana', Kind__c = 'New'),
            new Kvell_Message__c(Teacher__c = avery.Id, Date__c = MONDAY, Status__c = 'Draft', Channel__c = 'Copy', Body__c = 'Hi Avery', Kind__c = 'New')
        };
    }

    private static Id teacherId(String name) {
        return [SELECT Id FROM Kvell_Teacher__c WHERE Name = :name].Id;
    }

    private static Map<String, Object> get(String resource, Map<String, String> params) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/kvell/v1/' + resource;
        req.httpMethod = 'GET';
        req.params.putAll(params);
        return KvellApi.handleGet(req);
    }

    private static Map<String, Object> post(Map<String, Object> body) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/kvell/v1/act';
        req.httpMethod = 'POST';
        req.requestBody = Blob.valueOf(JSON.serialize(body));
        return KvellApi.handlePost(req);
    }

    private static String fresh() {
        return JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '');
    }

    private static Map<String, Object> change(List<Object> steps) {
        return new Map<String, Object>{ 'label' => 'A change', 'area' => 'Absences', 'action' => 'Added', 'group' => 'g1', 'seen' => fresh(), 'steps' => steps };
    }

    private static List<Object> absences(Integer n) {
        List<Object> steps = new List<Object>();
        for (Integer i = 1; i <= n; i++) {
            steps.add(new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Absence__c', 'fields' => new Map<String, Object>{
                'Teacher__c' => teacherId('Avery Example'), 'Date__c' => String.valueOf(MONDAY.addDays(i))
            } });
        }
        return steps;
    }

    private static List<Id> messageIds() {
        return new List<Id>(new Map<Id, Kvell_Message__c>([SELECT Id FROM Kvell_Message__c]).keySet());
    }

    // API-3 API-6
    @IsTest
    static void aReadIsTheScreensOwnWithSalesforcesTimeAndNoReasonOrRequestWords() {
        User dana = admin('Dana');
        Map<String, Object> answer;
        System.runAs(dana) {
            answer = get('center', new Map<String, String>{ 'from' => '2026-12-01', 'to' => '2027-01-07' });
        }
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        Assert.isNotNull(answer.get('now'));
        Assert.areEqual(dana.Id, answer.get('me'));
        String said = JSON.serialize(answer);
        Assert.isTrue(said.contains('Ana Example'), said);
        Assert.isFalse(said.contains('Private reason 7731'), 'no absence reason leaves Salesforce this way');
        Assert.isFalse(said.contains('Private words 4410'), 'no request words leave Salesforce this way');
        Map<String, List<SObject>> records = (Map<String, List<SObject>>) answer.get('records');
        Assert.areEqual(1, records.get('absences').size());
        Assert.areEqual(1, records.get('requests').size());
    }

    // API-3
    @IsTest
    static void aRangeOrResourceKvellCantReadIsRefusedInWordsAndHistoryReadsAsTheScreenReadsIt() {
        User dana = admin('Dana');
        System.runAs(dana) {
            Assert.areEqual('Choose a date range of up to two months.', get('center', new Map<String, String>{ 'from' => '2026-12-01', 'to' => '2027-03-01' }).get('message'));
            Assert.areEqual('Choose a date range of up to two months.', get('center', new Map<String, String>{ 'from' => 'soon', 'to' => '2027-01-01' }).get('message'));
            Assert.areEqual('Choose a date range of up to two months.', get('center', new Map<String, String>{ 'from' => '2026-13-45', 'to' => '2027-01-01' }).get('message'));
            Assert.areEqual('Kvell\'s connector has nothing called "rooms" to read.', get('rooms', new Map<String, String>()).get('message'));
            Map<String, Object> history = get('history', new Map<String, String>{ 'day' => String.valueOf(Date.today()) });
            Assert.areEqual(true, history.get('ok'), String.valueOf(history));
            Assert.areEqual(false, history.get('more'));
        }
    }

    // API-2
    @IsTest
    static void someoneWithoutKvellAdminIsRefusedInPlainWords() {
        User outsider = admin(null);
        String noAccess = 'You don\'t have access to Kvell. Ask your Salesforce administrator for the Kvell Admin permission set.';
        System.runAs(outsider) {
            Assert.areEqual(noAccess, get('center', new Map<String, String>{ 'from' => '2026-12-01', 'to' => '2027-01-07' }).get('message'));
            Assert.areEqual(noAccess, post(new Map<String, Object>{ 'action' => 'change', 'change' => change(absences(1)) }).get('message'));
            Assert.areEqual(noAccess, post(new Map<String, Object>{ 'action' => 'send', 'ids' => messageIds() }).get('message'));
        }
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c]);
    }

    // API-2 API-14
    @IsTest
    static void someoneWithoutKvellAdminIsRefusedBeforeKvellAsksFirst() {
        User outsider = admin(null);
        Integer absencesBefore = [SELECT COUNT() FROM Kvell_Absence__c];
        Map<String, Object> answer;
        System.runAs(outsider) {
            answer = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(absences(6)) });
        }
        Assert.areEqual(new Map<String, Object>{ 'ok' => false, 'kind' => 'refused', 'message' => KvellAnswers.NO_ACCESS }, answer);
        Assert.areEqual(absencesBefore, [SELECT COUNT() FROM Kvell_Absence__c]);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Support_Log__c]);
    }

    // API-8
    @IsTest
    static void aChangeGoesThroughKvellsDoorAsAScreenSendsItWithItsHistoryAndRefusals() {
        User dana = admin('Dana');
        Id room = [SELECT Id FROM Kvell_Room__c].Id;
        Map<String, Object> cover = new Map<String, Object>{
            'op' => 'cover', 'teacherId' => teacherId('Avery Example'), 'roomId' => room, 'date' => '2026-12-08', 'start' => '10:45', 'end' => '11:15'
        };
        Map<String, Object> saved;
        Map<String, Object> refused;
        System.runAs(dana) {
            Map<String, Object> c = change(new List<Object>{ cover });
            c.put('label', 'Added a cover, Avery Example in Infants 3');
            saved = post(new Map<String, Object>{ 'action' => 'change', 'change' => c });
            Map<String, Object> bad = cover.clone();
            bad.put('start', '9:3');
            refused = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(new List<Object>{ bad }) });
        }
        Assert.areEqual(true, saved.get('ok'), String.valueOf(saved));
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Cover__c]);
        Kvell_Change__c entry = [SELECT Label__c, CreatedById FROM Kvell_Change__c];
        Assert.areEqual('Added a cover, Avery Example in Infants 3', entry.Label__c);
        Assert.areEqual(dana.Id, entry.CreatedById);
        Assert.areEqual('refused', refused.get('kind'));
        Assert.areEqual('"9:3" isn\'t a time. Use hours and minutes, like 09:30.', refused.get('message'));
    }

    // API-9 API-501
    @IsTest
    static void onlyTheChangesTheConnectorOffersAreTaken() {
        User dana = admin('Dana');
        Id centerId = [SELECT Id FROM Kvell_Center__c].Id;
        Id messageId = messageIds()[0];
        System.runAs(dana) {
            String elsewhere = 'Please make that change in Kvell itself.';
            Assert.areEqual(elsewhere, post(new Map<String, Object>{ 'action' => 'change', 'change' => change(new List<Object>{
                new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Center__c', 'id' => centerId, 'fields' => new Map<String, Object>{ 'Name' => 'Other' } }
            }) }).get('message'));
            Assert.areEqual(elsewhere, post(new Map<String, Object>{ 'action' => 'change', 'change' => change(new List<Object>{
                new Map<String, Object>{ 'op' => 'links', 'kind' => 'roomAgeGroups' }
            }) }).get('message'));
            Assert.areEqual(elsewhere, post(new Map<String, Object>{ 'action' => 'change', 'change' => change(new List<Object>{
                new Map<String, Object>{ 'op' => 'removeLocation', 'o' => 'Kvell_Center__c', 'id' => centerId }
            }) }).get('message'), 'ACCESS-48');
            Assert.areEqual('Only Send marks a message sent. Nothing was saved.', post(new Map<String, Object>{ 'action' => 'change', 'change' => change(new List<Object>{
                new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Message__c', 'id' => messageId, 'fields' => new Map<String, Object>{ 'Status__c' => 'Sent' } }
            }) }).get('message'));
            Assert.areEqual('Please use Undo in Kvell itself.',
                post(new Map<String, Object>{ 'action' => 'change', 'change' => new Map<String, Object>{ 'undo' => messageId } }).get('message'));
            // API-501: erasing a person's details is for Kvell's screen alone, with or without steps beside it.
            Assert.areEqual('Please erase a person\'s details in Kvell itself. Nothing was erased.',
                post(new Map<String, Object>{ 'action' => 'change', 'change' => new Map<String, Object>{ 'erase' => centerId, 'name' => 'Ana Example', 'seen' => '2026-12-07T14:00:00.000Z' } }).get('message'));
            // API-502: when a job takes someone comes by an action of its own, never in a change.
            Assert.areEqual(elsewhere, post(new Map<String, Object>{ 'action' => 'change', 'change' => new Map<String, Object>{ 'taken' => new List<Object>(), 'seen' => fresh() } }).get('message'), 'API-502');
            Assert.areEqual('There was nothing to save.', post(new Map<String, Object>{ 'action' => 'taken', 'taken' => new List<Object>(), 'seen' => fresh() }).get('message'), 'a center not moved over keeps none');
            Assert.areEqual('Kvell couldn\'t read that change, so nothing was done.', post(new Map<String, Object>{ 'action' => 'change', 'change' => 'x' }).get('message'));
            Assert.areEqual('Kvell couldn\'t read that change, so nothing was done.', post(new Map<String, Object>{ 'action' => 'change', 'change' => change(new List<Object>{ 'x' }) }).get('message'));
            Assert.areEqual('Kvell\'s connector can\'t do "delete".', post(new Map<String, Object>{ 'action' => 'delete' }).get('message'));
            RestRequest unreadable = new RestRequest();
            unreadable.requestBody = Blob.valueOf('not json');
            Assert.areEqual('Kvell couldn\'t read that request, so nothing was done.', KvellApi.handlePost(unreadable).get('message'));
        }
        Assert.areEqual('Draft', [SELECT Status__c FROM Kvell_Message__c WHERE Id = :messageId].Status__c);
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c]);
    }

    /** Weekdays from one time to another, from this day on, as the rules write them. */
    private static Map<String, Object> weekdays(Date firstDay, String startAt, String endAt) {
        String day = '[{"start":"' + startAt + '","end":"' + endAt + '"}]';
        return (Map<String, Object>) JSON.deserializeUntyped(
            '{"version":1,"stretches":[{"from":"' + String.valueOf(firstDay).left(10) + '","to":null,"weeks":[[' + String.join(new List<String>{ day, day, day, day, day, '[]', '[]' }, ',') + ']]}],"days":[]}'
        );
    }

    // API-502 DATA-75 DATA-76 DATA-79
    @IsTest
    static void someonesOtherJobIsReadAsTimesAloneAndTheirTimesHereAreKept() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            KvellTestAccess.person('Hana', new List<String>{ 'Kvell_Admin' }, null);
        }
        User hana = KvellTestAccess.people().get('Hana');
        Id birch = KvellTestLocations.forPeopleChosen('Birch Example', KvellTestAccess.ZONE);
        String ana = String.valueOf(teacherId('Ana Example'));
        Kvell_Teacher__c other = new Kvell_Teacher__c(Center__c = birch, Name = 'Ana Example', Role__c = 'Lead', Active__c = true);
        insert other;
        List<Object> parts = new List<Object>();
        List<Object> letIns = new List<Object>();
        for (Id place : KvellTestAccess.locations().values()) {
            parts.add(KvellTestAccess.part((String) place, null));
            letIns.add(KvellTestAccess.letIn((String) place, hana.Id, KvellTestAccess.day(-30), null));
        }
        KvellTestAccess.moveOver(KvellTestAccess.center(parts, new List<Object>{ KvellTestAccess.user(hana.Id, true) }, new List<Object>(), letIns));
        KvellTestAccess.giveToQueue();
        KvellTestAccess.run(false);
        List<Kvell_Person_Job__c> rows = new List<Kvell_Person_Job__c>();
        // Last week, whenever this runs: its days are still kept.
        Date lastWeek = MONDAY.addDays(7 * (MONDAY.daysBetween(Date.today()) / 7 - 1));
        Date joinedOn = lastWeek.addDays(-6);
        String afternoons = JSON.serialize(weekdays(joinedOn, '13:00', '15:00'));
        for (String job : new List<String>{ ana, String.valueOf(other.Id) }) {
            rows.add(new Kvell_Person_Job__c(
                Person__c = 'p1', Job__c = job, By__c = String.valueOf(hana.Id), At__c = String.valueOf(joinedOn).left(10) + 'T15:00:00.000Z', Number__c = '1',
                Taken__c = job == ana ? null : afternoons, Length__c = job == ana ? null : afternoons.length(), // here it was never worked out
                Stretches__c = job == ana ? null : KvellTaken.read(afternoons).mostInALoad(), Version__c = job == ana ? null : KvellTaken.RULES_VERSION
            ));
        }
        KvellTestAccess.past('insert', rows);

        Map<String, String> week = new Map<String, String>{ 'from' => String.valueOf(lastWeek).left(10), 'to' => String.valueOf(lastWeek.addDays(4)).left(10), 'location' => 'Test Center' };
        Map<String, String> look = new Map<String, String>{ 'day' => String.valueOf(Date.today()), 'location' => 'Birch Example', 'since' => JSON.serialize(Datetime.now().addHours(-1)).replace('"', '') };
        Map<String, Object> kept = weekdays(joinedOn, '09:00', '12:00');
        kept.put('teacherId', ana);
        Test.startTest();
        System.runAs(hana) {
            Map<String, Object> answer = get('center', week);
            Assert.areEqual(new Set<String>{ 'ok', 'now', 'me', 'location', 'records', 'notHere', 'redo' }, answer.keySet(), 'what a read holds');
            List<Object> notHere = (List<Object>) answer.get('notHere');
            Assert.areEqual(5, notHere.size(), 'five afternoons');
            Assert.areEqual(new Map<String, Object>{ 'teacherId' => ana, 'date' => String.valueOf(lastWeek).left(10), 'start' => '13:00', 'end' => '15:00' }, notHere[0], 'who and when, and no more');
            Assert.areEqual(new List<Object>{ new Map<String, Object>{ 'teacherId' => ana, 'from' => String.valueOf(joinedOn).left(10), 'mark' => 0 } }, ((Map<String, Object>) answer.get('redo')).get('jobs'), 'whose times are to be worked out');
            Assert.isFalse(get('history', look).containsKey('told'), 'nothing told yet');
            Map<String, Object> done = post(new Map<String, Object>{ 'action' => 'taken', 'taken' => new List<Object>{ kept }, 'seen' => fresh(), 'location' => 'Test Center' });
            Assert.areEqual(new Map<String, Object>{ 'ok' => true }, done, 'they are kept, with no line in the history');
            Assert.isTrue(get('history', look).containsKey('told'), 'Birch is told something else since');
            done = post(new Map<String, Object>{ 'action' => 'taken', 'taken' => new List<Object>{ kept }, 'seen' => fresh(), 'location' => 'Test Center' });
            Assert.areEqual('These times couldn\'t be kept. Nothing was saved.', done.get('message'), 'they weren\'t asked for');
        }
        Test.stopTest();
        Kvell_Person_Job__c saved = [SELECT Taken__c, Redo__c FROM Kvell_Person_Job__c WHERE Job__c = :ana];
        Assert.areEqual(weekdays(joinedOn, '09:00', '12:00'), (Map<String, Object>) JSON.deserializeUntyped(saved.Taken__c), 'as they were sent');
        Assert.isNull(saved.Redo__c, 'nothing is waiting any more');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c], 'nobody did anything');
    }

    // API-14
    @IsTest
    static void aChangeSavingMoreThanFiveRecordsAsksFirstAndHappensOnlyOnTheSameCodeOnce() {
        User dana = admin('Dana');
        Map<String, Object> asked;
        Map<String, Object> wrong;
        Map<String, Object> done;
        Map<String, Object> again;
        Map<String, Object> five;
        System.runAs(dana) {
            asked = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(absences(6)) });
            wrong = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(absences(6)), 'confirm' => 'AAAAAA' });
            done = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(absences(6)), 'confirm' => ((String) asked.get('confirm')).toLowerCase() });
            again = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(absences(6)), 'confirm' => asked.get('confirm') });
            five = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(absences(5)) });
        }
        Assert.areEqual('ask', asked.get('kind'));
        Assert.areEqual('This saves 6 records (A change). Go ahead?', asked.get('message'));
        Assert.areEqual(new List<Object>{ '6 times away recorded' }, asked.get('would'));
        Assert.isTrue(Pattern.matches('[34679ACDEFGHJKMNPQRTUVWXY]{6}', (String) asked.get('confirm')), String.valueOf(asked.get('confirm')));
        Assert.areEqual(5, asked.get('minutes'));
        Assert.areEqual('ask', wrong.get('kind'));
        Assert.isTrue(((String) wrong.get('message')).startsWith('Nothing was done: something changed, or more than 5 minutes passed.'), String.valueOf(wrong.get('message')));
        Assert.areEqual(true, done.get('ok'), String.valueOf(done));
        // Good once: what it allowed wrote a history entry, so the same code no longer matches.
        Assert.areEqual('ask', again.get('kind'));
        Assert.areEqual(true, five.get('ok'), 'five records save without asking');
        Assert.areEqual(1 + 6 + 5, [SELECT COUNT() FROM Kvell_Absence__c]);
    }

    // API-14
    @IsTest
    static void draftedMessagesAloneNeverAskAndAYesExpiresAfterFiveMinutes() {
        User dana = admin('Dana');
        Id ana = teacherId('Ana Example');
        List<Object> drafts = new List<Object>();
        for (Integer i = 1; i <= 6; i++) {
            drafts.add(new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Message__c', 'fields' => new Map<String, Object>{
                'Teacher__c' => ana, 'Date__c' => String.valueOf(MONDAY.addDays(i)), 'Status__c' => 'Draft', 'Channel__c' => 'Copy', 'Body__c' => 'Hi'
            } });
        }
        Map<String, Object> drafted;
        Map<String, Object> late;
        System.runAs(dana) {
            drafted = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(drafts) });
            KvellApi.minuteInTest = 1000;
            Map<String, Object> asked = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(absences(6)) });
            KvellApi.minuteInTest = 1005;
            late = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(absences(6)), 'confirm' => asked.get('confirm') });
        }
        Assert.areEqual(true, drafted.get('ok'), String.valueOf(drafted));
        Assert.areEqual('ask', late.get('kind'), 'five minutes on, the yes is too old');
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Absence__c]);
    }

    // API-13
    @IsTest
    static void sendingAsksFirstSendsOnlyOnTheSameCodeAndIsKeptInTheHistory() {
        User dana = admin('Dana');
        List<Id> ids = messageIds();
        Map<String, Object> asked;
        Map<String, Object> sent;
        Map<String, Object> twice;
        System.runAs(dana) {
            asked = post(new Map<String, Object>{ 'action' => 'send', 'ids' => ids });
            Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Message__c WHERE Status__c = 'Draft'], 'nothing is sent by asking');
            sent = post(new Map<String, Object>{ 'action' => 'send', 'ids' => ids, 'confirm' => asked.get('confirm') });
            twice = post(new Map<String, Object>{ 'action' => 'send', 'ids' => ids, 'confirm' => asked.get('confirm') });
        }
        Assert.areEqual('ask', asked.get('kind'));
        Assert.areEqual('Send 2 messages? This can\'t be undone.', asked.get('message'));
        Assert.areEqual(new List<Object>{
            'Ana Example, Mon, Dec 7, marked as sent (copied by you)', 'Avery Example, Mon, Dec 7, marked as sent (copied by you)'
        }, asked.get('would'));
        Assert.areEqual(true, sent.get('ok'), String.valueOf(sent));
        Assert.areEqual(2, ((List<Object>) sent.get('results')).size());
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Message__c WHERE Status__c = 'Sent']);
        Assert.areEqual('Sent 2 messages', [SELECT Label__c FROM Kvell_Change__c].Label__c);
        Assert.areEqual('refused', twice.get('kind'));
        Assert.isTrue(((String) twice.get('message')).endsWith('was already sent or set aside, so nothing was sent.'), String.valueOf(twice.get('message')));
    }

    // API-13
    @IsTest
    static void sendingWithoutMessagesOrWithOnesGoneIsRefusedInWords() {
        User dana = admin('Dana');
        List<Id> ids = messageIds();
        Kvell_Message__c gone = [SELECT Id FROM Kvell_Message__c LIMIT 1];
        delete gone;
        System.runAs(dana) {
            Assert.areEqual('Choose a message to send.', post(new Map<String, Object>{ 'action' => 'send', 'ids' => new List<Id>() }).get('message'));
            Assert.areEqual('Kvell couldn\'t tell which messages to send, so nothing was sent.', post(new Map<String, Object>{ 'action' => 'send', 'ids' => new List<Object>{ 'nope' } }).get('message'));
            Assert.areEqual('Nothing was sent: some of those messages are no longer available. Please read the list again.',
                post(new Map<String, Object>{ 'action' => 'send', 'ids' => ids }).get('message'));
        }
    }

    // API-16
    @IsTest
    static void aProblemKvellCantExplainEndsWithASupportCodeKeptForSupport() {
        User dana = admin('Dana');
        KvellApi.failInTest = true;
        Map<String, Object> reading;
        Map<String, Object> acting;
        System.runAs(dana) {
            reading = get('center', new Map<String, String>());
            acting = post(new Map<String, Object>{ 'action' => 'send', 'ids' => messageIds() });
        }
        Assert.areEqual('problem', reading.get('kind'));
        String code = (String) reading.get('code');
        Assert.isTrue(Pattern.matches('[34679ACDEFGHJKMNPQRTUVWXY]{3}-[34679ACDEFGHJKMNPQRTUVWXY]{3}', code), code);
        Assert.isTrue(((String) reading.get('message')).endsWith('For support: ' + code + '.'), String.valueOf(reading.get('message')));
        Assert.isTrue(((String) acting.get('message')).startsWith('Something went wrong, and nothing was done.'), String.valueOf(acting.get('message')));
        Assert.areEqual(2, [SELECT COUNT() FROM Kvell_Support_Log__c]);
    }

    // API-2 API-3
    @IsTest
    static void theRestEntryPointsAnswerJsonWithKvellsOwnKinds() {
        User dana = admin('Dana');
        System.runAs(dana) {
            RestContext.request = new RestRequest();
            RestContext.request.requestURI = '/services/apexrest/kvell/v1/center';
            RestContext.request.params.putAll(new Map<String, String>{ 'from' => '2026-12-01', 'to' => '2027-01-07' });
            RestContext.response = new RestResponse();
            KvellApi.read();
            Assert.areEqual(200, RestContext.response.statusCode);
            Assert.areEqual(true, ((Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString())).get('ok'));
            RestContext.request = new RestRequest();
            RestContext.request.requestURI = '/services/apexrest/kvell/v1/act';
            RestContext.request.requestBody = Blob.valueOf('{"action":"send","ids":[]}');
            RestContext.response = new RestResponse();
            KvellApi.act();
            Map<String, Object> answer = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
            Assert.areEqual(200, RestContext.response.statusCode, 'a refusal is still an answer');
            Assert.areEqual('refused', answer.get('kind'));
        }
    }

    // API-14
    @IsTest
    static void withoutASessionToKeyItToKvellRefusesToAskAndUnreadableWordsAreKvellsOwn() {
        User dana = admin('Dana');
        Kvell_Center__c center = [SELECT Id FROM Kvell_Center__c];
        center.Words__c = 'not words';
        update center;
        Map<String, Object> asked;
        Map<String, Object> refused;
        System.runAs(dana) {
            asked = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(absences(6)) });
            KvellApi.keyInTest = '';
            refused = post(new Map<String, Object>{ 'action' => 'change', 'change' => change(absences(6)) });
        }
        Assert.areEqual(new List<Object>{ '6 absences recorded' }, asked.get('would'));
        Assert.areEqual('Kvell can\'t ask first over this connection, so nothing was done.', refused.get('message'));
        Assert.areEqual(1, [SELECT COUNT() FROM Kvell_Absence__c]);
    }

    // API-14
    @IsTest
    static void aTypedCodeIsComparedWholeInConstantTime() {
        Assert.isTrue(KvellApi.sameCode('K7Q4MX', 'K7Q4MX'), 'the same code matches');
        Assert.isFalse(KvellApi.sameCode('K7Q4MY', 'K7Q4MX'), 'one letter off does not');
        Assert.isFalse(KvellApi.sameCode('K7Q4M', 'K7Q4MX'), 'a shorter code does not');
        Assert.isFalse(KvellApi.sameCode('K7Q4MXX', 'K7Q4MX'), 'a longer code does not');
        Assert.isFalse(KvellApi.sameCode('', 'K7Q4MX'), 'nothing does not');
        Assert.isFalse(KvellApi.sameCode(null, 'K7Q4MX'), 'no code does not');
    }

    // API-16
    @IsTest
    static void theCodeIsSaidEvenWhenItsLogCantBeKept() {
        User outsider = admin(null);
        KvellApi.failInTest = true;
        Map<String, Object> answer;
        System.runAs(outsider) {
            answer = post(new Map<String, Object>{ 'action' => 'send' });
        }
        Assert.areEqual('problem', answer.get('kind'));
        Assert.isTrue(((String) answer.get('message')).endsWith('For support: ' + answer.get('code') + '.'), String.valueOf(answer.get('message')));
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Support_Log__c]);
    }
}
