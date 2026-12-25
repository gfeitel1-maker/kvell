/**
 * A center's move to People and access up to the yes (KvellMove, KvellMoveLook, KvellMoveFacts; docs/engineering/access-move.md): who
 * may open it, the page, each refusal, the mark, what stops a yes, and the hold. The switch is KvellMoveSwitchTest's, what comes after
 * it KvellMoveAfterTest's, and other kinds of center KvellMoveCopiesTest's. Every test begins with Riley's move open and looked at.
 * Every name is invented.
 */
@IsTest
private class KvellMoveTest {
    private static final String NOTHING_SAVED = ' Nothing was saved.';
    private static final String NOTHING_MOVED = ' Nothing was moved.';

    /** Maple every admin's, Birch for Dana, Cedar Blake's own; two hold the old permission; Riley and Morgan each run the account. */
    @TestSetup
    static void aCenterWithItsMoveOpen() {
        KvellTestMove.makeUsual();
        Test.startTest(); // its own count of queries
        KvellTestMove.openAndLook();
        Test.stopTest();
    }

    private static Map<String, Object> usual() {
        return KvellTestMove.usual();
    }

    /** Why open() or takeOver() refused this person; null when it didn't. */
    private static String refusalOf(String first, Boolean takesOver) {
        KvellTestMove.fresh();
        String said;
        System.runAs(KvellTestMove.people.get(first)) {
            try {
                if (takesOver) KvellMove.takeOver();
                else KvellMove.open();
            } catch (KvellMove.RefusedException e) {
                said = e.getMessage();
            }
        }
        return said;
    }

    private static void noPageFor(String first, String what) {
        try {
            KvellTestMove.page(first);
            Assert.fail(what + ': the page opened');
        } catch (AuraHandledException e) {
            Assert.areEqual('There\'s no move here for you to look at.', e.getMessage(), what);
        }
    }

    private static Boolean isShownTo(String first) {
        KvellTestMove.fresh();
        Boolean shown;
        System.runAs(KvellTestMove.people.get(first)) {
            shown = KvellMove.isShown();
        }
        return shown;
    }

    private static void freeze(String first) {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            UserLogin login = [SELECT Id FROM UserLogin WHERE UserId = :KvellTestMove.people.get(first).Id];
            login.IsFrozen = true;
            update login;
        }
    }

    // ---------- who may open it ----------

    // ACCESS-73: Until someone who runs the account opens one there is no move for anybody: not for them, not for an admin, not for who holds the old permission.
    @IsTest
    static void nobodyElseOpensAMove() {
        withNoMove();
        for (String first : new List<String>{ 'Dana', 'Oakley' }) {
            for (Boolean takesOver : new List<Boolean>{ false, true }) Assert.areEqual(KvellMove.NOT_THE_RUNNER, refusalOf(first, takesOver), first + ', takes over: ' + takesOver);
        }
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Move__c], 'nothing is made');
        for (String first : new List<String>{ 'Dana', 'Oakley', 'Riley' }) {
            noPageFor(first, first);
            Assert.isFalse(isShownTo(first), 'nor does a load say so to ' + first);
        }
        KvellTestMove.refused('notYours', 'There\'s no move here for you to look at.' + NOTHING_SAVED, KvellTestMove.sent(KvellTestMove.doing('look')), 'a change');
        Assert.isNull(refusalOf('Riley', false), 'whoever runs the account opens it');
        Assert.isTrue(isShownTo('Riley') && !isShownTo('Dana') && !isShownTo('Oakley'), 'and it is shown to them alone');
    }

    // It takes someone who runs the account, and one of them at a time: another is told whose it is, and may throw the draft away.
    @IsTest
    static void oneOfThoseWhoRunTheAccountAtATime() {
        KvellTestMove.meet();
        KvellTestMove.answer(usual());
        for (Boolean takesOver : new List<Boolean>{ false, true }) Assert.areEqual(KvellMove.NOT_THE_RUNNER, refusalOf('Oakley', takesOver), 'someone with the old permission');
        noPageFor('Oakley', 'nor do they see it');
        noPageFor('Morgan', 'nor does another who runs the account');
        Assert.isTrue(isShownTo('Riley') && !isShownTo('Morgan') && !isShownTo('Oakley'), 'only Riley\'s load says so');
        String said = refusalOf('Morgan', false);
        Assert.isTrue(said.startsWith('Riley Example has a move open already, until ') && said.contains('KvellMove.takeOver();'), said);
        Assert.areEqual(1, KvellTestMove.row().Draft_Number__c.intValue(), 'the draft is as it was');

        Assert.isNull(refusalOf('Morgan', true), 'Morgan takes over');
        noPageFor('Riley', 'and Riley\'s is gone');
        Assert.areEqual('{}', KvellTestMove.row().Answers__c, 'with every answer');
        Assert.areEqual(0, KvellTestMove.row().Draft_Number__c.intValue(), 'the draft starts afresh');
        Assert.areEqual('looking', KvellTestMove.page('Morgan').get('stage'), 'and Kvell looks again');
    }

    // ACCESS-73: Whoever opened it must still run the account when they look: both rights, looked up then.
    @IsTest
    static void whoeverNoLongerRunsTheAccountSeesNoPage() {
        KvellTestMove.meet();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            update new User(Id = KvellTestMove.people.get('Riley').Id, ProfileId = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1].Id);
        }
        noPageFor('Riley', 'without the rights');
        Assert.isFalse(isShownTo('Riley'), 'nor does a load say so');
        Assert.areEqual(KvellMove.NOT_THE_RUNNER, refusalOf('Riley', false), 'nor can they open it again');
    }

    // ACCESS-73: One of the two rights alone, however often, is not enough; both are, from one permission set or from two.
    @IsTest
    static void oneOfTheTwoRightsIsNotEnough() {
        PermissionSet neither = new PermissionSet(PermissionsModifyAllData = false, PermissionsManageUsers = false);
        PermissionSet data = new PermissionSet(PermissionsModifyAllData = true, PermissionsManageUsers = false);
        PermissionSet users = new PermissionSet(PermissionsModifyAllData = false, PermissionsManageUsers = true);
        PermissionSet both = new PermissionSet(PermissionsModifyAllData = true, PermissionsManageUsers = true);
        Assert.isFalse(KvellMove.giveBoth(new List<PermissionSet>()), 'nothing');
        Assert.isFalse(KvellMove.giveBoth(new List<PermissionSet>{ data, neither, data }), 'Modify All Data alone');
        Assert.isFalse(KvellMove.giveBoth(new List<PermissionSet>{ users, neither, users }), 'Manage Users alone');
        Assert.isTrue(KvellMove.giveBoth(new List<PermissionSet>{ neither, both }), 'both from one');
        Assert.isTrue(KvellMove.giveBoth(new List<PermissionSet>{ data, users }) && KvellMove.giveBoth(new List<PermissionSet>{ users, data }), 'one from each');
    }

    // ACCESS-73: Someone frozen runs the account no more, though a session of theirs may go on: no page, no change, and no opening it again.
    @IsTest
    static void aFrozenRunnerSeesNoPage() {
        KvellTestMove.meet();
        freeze('Riley');
        noPageFor('Riley', 'frozen');
        Assert.isFalse(isShownTo('Riley'), 'nor does a load say so');
        KvellTestMove.refused('notYours', 'There\'s no move here for you to look at.' + NOTHING_SAVED, KvellTestMove.sent(KvellTestMove.doing('look')), 'a change');
        for (Boolean takesOver : new List<Boolean>{ false, true }) Assert.areEqual(KvellMove.NOT_THE_RUNNER, refusalOf('Riley', takesOver), 'takes over: ' + takesOver);
        Assert.isNull(refusalOf('Morgan', true), 'another who runs the account can take over');
    }

    // It lasts 14 days. Opened again before that it keeps the draft and lasts 14 days from then; after it, it starts afresh, for anyone who runs the account.
    @IsTest
    static void itLastsTwoWeeks() {
        KvellTestMove.meet();
        KvellTestMove.answer(usual());
        Datetime begun = Datetime.now();
        KvellAccessNow.atInTest = begun.addDays(13);
        Assert.areEqual('draft', KvellTestMove.page().get('stage'), 'still there on the 13th day');
        KvellTestMove.open('Riley');
        Assert.areEqual(1, KvellTestMove.row().Draft_Number__c.intValue(), 'opened again it keeps the draft');
        KvellAccessNow.atInTest = begun.addDays(26);
        Assert.areEqual('looking', KvellTestMove.page().get('stage'), 'for 14 days more');
        KvellAccessNow.atInTest = begun.addDays(28);
        noPageFor('Riley', 'and then it is gone');
        Assert.isFalse(isShownTo('Riley'), 'from the load too');
        Assert.isNull(refusalOf('Morgan', false), 'anyone who runs the account may open one');
        Assert.areEqual('{}', KvellTestMove.row().Answers__c, 'and the draft went with it');
    }

    // The record is Kvell's alone: nobody makes, changes, deletes or restores it by hand.
    @IsTest
    static void nobodyChangesTheRecordByHand() {
        KvellTestMove.meet();
        Kvell_Move__c row = KvellTestMove.row();
        for (String operation : new List<String>{ 'insert', 'update', 'delete' }) {
            try {
                KvellTestAccess.plainly(operation, operation == 'insert' ? new Kvell_Move__c(Key__c = 'center') : new Kvell_Move__c(Id = row.Id));
                Assert.fail('the ' + operation + ' went through');
            } catch (DmlException e) {
                Assert.isTrue(e.getMessage().contains(KvellMove.NOT_BY_HAND), operation + ': ' + e.getMessage());
            }
        }
    }

    // ---------- the page ----------

    // Everything the page shows before an answer: who opens what and why, what is asked, and nothing that a yes would act on yet.
    @IsTest
    static void thePageShowsWhoOpensWhatAndAsks() {
        KvellTestMove.meet();
        Map<String, Object> page = KvellTestMove.page();
        Assert.areEqual(new Set<String>{
            'ok', 'me', 'stage', 'until', 'zone', 'salesforce', 'locations', 'people', 'shares', 'answers', 'draft', 'ask', 'opens', 'notOver', 'nobody', 'center', 'lookedAt', 'mark'
        }, page.keySet(), 'its fields');
        Assert.areEqual('draft', page.get('stage'), 'it can be answered');
        Assert.areEqual(KvellTestMove.idOf('Riley'), page.get('me'), 'by Riley');
        Assert.areEqual(KvellTestAccess.ZONE, page.get('zone'), 'in the locations\' own zone');
        Assert.areEqual(new Set<String>{ 'keep Riley', 'keep Morgan', 'super Oakley', 'super Casey' }, askedOf(page, new Set<String>{ 'keep', 'super' }), 'who must be answered for');
        Set<String> opens = KvellTestMove.opens(page);
        for (String one : new List<String>{
            'Maple Dana everyone > inCharge', 'Maple Sam everyone > inCharge', 'Birch Dana chosen > letIn', 'Cedar Blake owns > inCharge', 'Maple Oakley old+everyone > null', 'Birch Oakley old > null',
            'Birch Riley salesforce > null', 'Cedar Morgan salesforce > null'
        }) Assert.isTrue(opens.contains(one), one + ', of ' + opens);
        for (Object person : (List<Object>) page.get('people')) {
            Map<String, Object> one = (Map<String, Object>) person;
            Assert.areEqual(one.get('Id') == KvellTestMove.idOf('Morgan') ? 'otherSet' : 'yes', one.get('Uses'), 'whether they can use Kvell: ' + one);
            Assert.areEqual(one.get('Id') == KvellTestMove.idOf('Riley'), one.get('Runner'), 'who is making the move: ' + one);
        }
        Map<String, Object> salesforce = (Map<String, Object>) page.get('salesforce');
        Assert.areEqual('ready', salesforce.get('queue'), 'the queue');
        Assert.isTrue(salesforce.containsKey('stopped') && salesforce.get('stopped') == null, 'nothing has stopped');
        Assert.areEqual(new List<Object>(), salesforce.get('fromFile'), 'none is from a file');
        for (Object position : (List<Object>) ((Map<String, Object>) page.get('center')).get('positions')) Assert.isFalse(((Map<String, Object>) position).containsKey('Holders'), 'no holder is said twice');
        KvellTestMove.assertNotMoved('looking at it');
    }

    private static Set<String> askedOf(Map<String, Object> page, Set<String> kinds) {
        Set<String> found = new Set<String>();
        for (String one : KvellTestMove.asked(page)) if (kinds.contains(one.substringBefore(' '))) found.add(one);
        return found;
    }

    // Two looks with nothing changed have one mark, whatever was planned in between; an answer changes it.
    @IsTest
    static void twoLooksWithNothingChangedHaveOneMark() {
        KvellTestMove.meet();
        KvellTestMove.answer(usual());
        String mark = (String) KvellTestMove.page().get('mark');
        Assert.areEqual(64, mark.length(), 'a digest');
        KvellTestLocations.fill(KvellTestMove.places.get('Birch'));
        Test.startTest(); // its own count of queries
        KvellTestMove.ok(KvellTestMove.sent(KvellTestMove.doing('look')), 'look again');
        Assert.areEqual(new Set<String>{ 'ok', 'me', 'stage', 'until', 'zone', 'salesforce' }, KvellTestMove.page().keySet(), 'while it looks there is nothing more');
        KvellTestMove.ok(KvellTestMove.sent(KvellTestMove.doing('look')), 'asked for twice');
        Assert.areEqual(new List<String>{ 'look' }, KvellMove.askedInTest, 'it starts no second one');
        KvellTestMove.work();
        Assert.areEqual(mark, KvellTestMove.page().get('mark'), 'the same mark');
        Map<String, Object> other = usual();
        other.put('Name', 'Another Example');
        KvellTestMove.answer(other);
        Assert.areNotEqual(mark, KvellTestMove.page().get('mark'), 'another answer, another mark');
        Test.stopTest();
    }

    // The queue the package didn't bring is made first, by itself; and a look whose job is gone can be started again.
    @IsTest
    static void aLookThatStoppedCanBeStartedAgain() {
        KvellTestMove.meet();
        KvellAccessDepartments.queueName = 'Kvell_Example_Queue'; // one there isn't
        KvellTestMove.ok(KvellTestMove.sent(KvellTestMove.doing('look')), 'look again');
        Assert.areEqual(new List<String>{ 'queue' }, KvellMove.askedInTest, 'the queue comes before the look');
        Assert.areEqual('making', ((Map<String, Object>) KvellTestMove.page().get('salesforce')).get('queue'), 'it is being made');
        KvellMove.askedInTest.clear();
        KvellMove.runningInTest = false; // the job failed
        Map<String, Object> page = KvellTestMove.page();
        Assert.areEqual('draft', page.get('stage'), 'nothing is looking any more');
        Assert.areEqual('failed', ((Map<String, Object>) page.get('salesforce')).get('queue'), 'and the queue isn\'t there');
        KvellTestMove.refused('notReady', 'Getting Salesforce ready. Please try again in a few minutes.' + NOTHING_MOVED, KvellTestMove.yes(), 'a yes');
        KvellTestMove.ok(KvellTestMove.sent(KvellTestMove.doing('look')), 'try again');
        Assert.areEqual(new List<String>{ 'queue' }, KvellMove.askedInTest, 'the queue again');

        KvellMove.runningInTest = true;
        Assert.areEqual('queue', KvellTestMove.workOne(), 'the step that makes it');
        Assert.areEqual(new List<String>{ 'look' }, KvellMove.askedInTest, 'and then the look');
        Group made = [SELECT Id, Type FROM Group WHERE DeveloperName = 'Kvell_Example_Queue'];
        Assert.areEqual('Queue', made.Type, 'a queue');
        Assert.areEqual(1, [SELECT COUNT() FROM QueueSobject WHERE QueueId = :made.Id AND SobjectType = 'Kvell_Center__c'], 'which may own a location');
        Assert.areEqual(0, [SELECT COUNT() FROM GroupMember WHERE GroupId = :made.Id], 'with nobody in it');
        Assert.areEqual('ready', ((Map<String, Object>) KvellTestMove.page().get('salesforce')).get('queue'), 'and the page says so');
    }

    // The step that tries a move never ran, or found the record held: that says nothing of the center's size, and it can be looked at again.
    @IsTest
    static void aTryThatNeverRanIsNotTooLarge() {
        KvellTestMove.meet();
        KvellTestMove.answer(usual());
        KvellTestMove.sent(KvellTestMove.doing('look'));
        KvellTestMove.workOne();
        Test.startTest(); // its own count of queries
        Assert.areEqual(new List<String>{ 'try' }, KvellMove.askedInTest, 'the look is over, and it is to be tried');
        KvellMove.askedInTest.clear(); // Salesforce took no more jobs just then
        KvellMove.runningInTest = false;
        KvellMove.endedInTest = false;
        Map<String, Object> page = KvellTestMove.page();
        Assert.areEqual('draft', page.get('stage'), 'nothing is looking any more');
        Assert.isNull(((Map<String, Object>) page.get('salesforce')).get('stopped'), 'and nothing is said of its size');
        Assert.isNull(page.get('lookedAt'), 'no look has finished');
        KvellTestMove.refused(
            'notReady', 'Getting Salesforce ready. Please try again in a few minutes.' + NOTHING_MOVED, KvellTestMove.sent(new Map<String, Object>{ 'do' => 'yes', 'mark' => 'any' }), 'a yes'
        );
        KvellMove.runningInTest = true;
        KvellMove.busyInTest = true;
        KvellTestMove.work('try', KvellTestMove.row().Asked__c);
        KvellMove.busyInTest = false;
        Assert.areEqual(new List<String>{ 'try' }, KvellMove.askedInTest, 'held by someone else, it asks to be tried again');
        KvellTestMove.work();
        Assert.isNotNull(KvellTestMove.page().get('mark'), 'and then it can be said yes to');
        Test.stopTest();
    }

    // A center too large for a page to work out is found so by a job, before any yes, and said; so is one whose job Salesforce ended.
    @IsTest
    static void aCenterTooLargeIsSaidBeforeTheYes() {
        KvellTestMove.meet();
        KvellTestMove.answer(usual());
        String mark = (String) KvellTestMove.page().get('mark');
        Test.startTest(); // its own count of queries
        KvellTestMove.sent(KvellTestMove.doing('look'));
        KvellMoveFacts.mostHeap = 1;
        Assert.areEqual('look', KvellTestMove.workOne(), 'the look');
        Assert.areEqual('looking', KvellTestMove.page().get('stage'), 'it is being tried');
        KvellMove.runningInTest = false;
        KvellMove.endedInTest = true; // Salesforce ended that job
        Assert.areEqual('tooLarge', KvellTestMove.stopped(), 'known by what was written before it');
        KvellMove.runningInTest = true;
        KvellTestMove.work();
        Map<String, Object> page = KvellTestMove.page();
        Assert.areEqual('draft', page.get('stage'), 'the look is over');
        Assert.areEqual('tooLarge', KvellTestMove.stopped(), 'and it says why');
        Assert.areEqual(new List<Object>(), page.get('people'), 'with nothing to show');
        Assert.isNull(page.get('mark'), 'and nothing to say yes to');
        KvellTestMove.refused(
            'tooLarge', 'This center has too many people and locations for Kvell to move, so nothing was moved.', KvellTestMove.sent(new Map<String, Object>{ 'do' => 'yes', 'mark' => mark }), 'a yes'
        );
        Test.stopTest();
        KvellTestMove.assertNotMoved('too large');
    }

    // ---------- each refusal ----------

    @IsTest
    static void eachRefusalSaysWhyAndChangesNothing() {
        KvellTestMove.meet();
        String before = JSON.serialize(KvellTestMove.row());
        String unreadable = 'That didn\'t go through. Please reload the page and try again.';
        for (String text : new List<String>{
            null, '', 'Maple', '[]', '{}', '{"do":"dance"}', '{"do":"answer"}', '{"do":"answer","draft":0,"answers":[]}', '{"do":"answer","draft":"0","answers":{}}', '{"do":"answer","draft":0,"answers":{"Keep":7}}',
            '{"do":"answer","draft":0,"answers":{"Name":"Half \uFFFD"}}', '{"do":"look","note":"' + 'x'.repeat(530000) + '"}'
        }) KvellTestMove.refused('unreadable', unreadable + NOTHING_SAVED, KvellTestMove.sentText('Riley', text), 'sent ' + (text == null ? null : text.left(80)));
        KvellTestMove.refused('unreadable', unreadable + NOTHING_MOVED, KvellTestMove.sent(KvellTestMove.doing('yes')), 'a yes to nothing');
        for (String first : new List<String>{ 'Morgan', 'Oakley' }) {
            KvellTestMove.refused('notYours', 'There\'s no move here for you to look at.' + NOTHING_SAVED, KvellTestMove.sentText(first, '{"do":"dance"}'), 'asked by ' + first + ', before anything else');
        }
        for (String what : new List<String>{ 'goOn', 'sayLooked' }) KvellTestMove.refused('notMoved', 'This center isn\'t moved over yet.' + NOTHING_SAVED, KvellTestMove.sent(KvellTestMove.doing(what)), what);
        KvellTestMove.refused('notHere', 'People are added in Salesforce, by giving them Kvell Admin.' + NOTHING_SAVED, KvellTestMove.sent(new Map<String, Object>{ 'do' => 'add', 'email' => 'pat@example.invalid' }), 'add');
        KvellTestMove.refused('unanswered', 'Something still needs your answer.' + NOTHING_MOVED, KvellTestMove.yes(), 'a yes too early');
        KvellTestMove.refused(
            'shown', 'Something changed since you read this. Please look at it again.' + NOTHING_MOVED, KvellTestMove.sent(new Map<String, Object>{ 'do' => 'yes', 'mark' => 'another' }), 'a yes to something else'
        );
        Assert.areEqual(before, JSON.serialize(KvellTestMove.row()), 'nothing has changed');
        KvellMove.busyInTest = true;
        KvellTestMove.refused('holding', 'It\'s being moved now.' + NOTHING_SAVED, KvellTestMove.sent(KvellTestMove.doing('look')), 'while a job has the record');
        KvellMove.busyInTest = false;
    }

    // Thousands of answers about one person at one location each are kept, shorter than they were sent, and come back as they were given.
    @IsTest
    static void thousandsOfPlacesAreKept() {
        KvellTestMove.meet();
        List<Object> places = new List<Object>();
        Set<String> said = new Set<String>();
        for (Integer person = 0; person < 40; person++) {
            for (Integer location = 0; location < 50; location++) {
                String how = Math.mod(location, 2) == 0 ? 'letIn' : 'leaveOut';
                String user = '005000000000' + String.valueOf(100000 + person);
                String place = 'a00000000000' + String.valueOf(100000 + location);
                places.add(new Map<String, Object>{ 'User' => user, 'Location' => place, 'As' => how });
                said.add(user + ' ' + place + ' ' + how);
            }
        }
        Map<String, Object> answers = usual();
        answers.put('Places', places);
        Assert.isTrue(JSON.serialize(answers).length() > 131072, 'longer than the field');
        KvellTestMove.answer(answers);
        Test.startTest(); // its own count of time
        Set<String> kept = new Set<String>();
        for (Object raw : (List<Object>) ((Map<String, Object>) KvellTestMove.page().get('answers')).get('Places')) {
            Map<String, Object> one = (Map<String, Object>) raw;
            kept.add(one.get('User') + ' ' + one.get('Location') + ' ' + one.get('As'));
        }
        Assert.areEqual(said, kept, 'each of them');
        Test.stopTest();
    }

    // More than can be kept is found by the look, before anyone begins to answer.
    @IsTest
    static void answersThatCouldNotBeKeptAreFoundBeforeTheYes() {
        KvellTestMove.meet();
        KvellMoveFacts.mostAnswers = 500;
        Test.startTest(); // its own count of queries
        KvellTestMove.sent(KvellTestMove.doing('look'));
        KvellTestMove.work();
        Assert.areEqual('tooLarge', KvellTestMove.stopped(), 'said on the page');
        KvellTestMove.refused(
            'tooLarge', 'This center has too many people and locations for Kvell to move, so nothing was moved.', KvellTestMove.sent(new Map<String, Object>{ 'do' => 'yes', 'mark' => 'any' }), 'a yes'
        );
        Test.stopTest();
    }

    // Records too long for where they are kept stop the yes in the call; and the job, should they be so only then.
    @IsTest
    static void recordsThatDoNotFitStopTheYes() {
        KvellTestMove.meet();
        KvellTestMove.answer(usual());
        String mark = (String) KvellTestMove.page().get('mark');
        Test.startTest(); // its own count of queries
        KvellAccessStore.most = 100;
        Map<String, Object> yes = new Map<String, Object>{ 'do' => 'yes', 'mark' => mark };
        KvellTestMove.refused('notKept', 'Kvell couldn\'t keep who has access, so nothing was moved.', KvellTestMove.sent(yes), 'a yes');
        Assert.areEqual('draft', KvellTestMove.row().Stage__c, 'nothing is held');
        KvellAccessStore.most = 131072;
        KvellTestMove.ok(KvellTestMove.sent(yes), 'once they fit');
        KvellAccessStore.most = 100;
        KvellTestMove.lastPiece();
        KvellAccessStore.most = 131072;
        KvellTestMove.assertNotMoved('records that don\'t fit');
        Assert.areEqual('notKept', KvellTestMove.stopped(), 'and the page says so');
        Test.stopTest();
    }

    // ---------- a person erased ----------

    /** Ana Example, a teacher at Maple with no account, ready to be erased; and answers that name her in words someone typed. */
    private static Map<String, Object> namingAna() {
        insert new Kvell_Teacher__c(Center__c = KvellTestMove.places.get('Maple'), Name = 'Ana Example', Role__c = 'Lead', Active__c = false);
        Map<String, Object> answers = usual();
        answers.put('Name', 'Ana Example School');
        answers.put('Titles', new List<Object>{ new Map<String, Object>{ 'Location' => (String) KvellTestMove.places.get('Maple'), 'Title' => 'Rooms of Ana Example' } });
        return answers;
    }

    private static void eraseAna() {
        KvellTestMove.fresh();
        Map<String, Object> answer;
        System.runAs(KvellTestMove.people.get('Oakley')) {
            answer = KvellController.applyChange(JSON.serialize(new Map<String, Object>{
                'erase' => [SELECT Id FROM Kvell_Teacher__c WHERE Name = 'Ana Example'].Id, 'name' => 'Ana Example', 'location' => KvellTestMove.places.get('Maple'),
                'seen' => JSON.serialize(Datetime.now().addMinutes(1)).replace('"', '')
            }));
        }
        Assert.areEqual(true, answer.get('ok'), 'erased: ' + answer);
    }

    // A teacher erased is taken out of the draft's typed words, one that ran out too, and a tab that still has the old words can't send them back.
    @IsTest
    static void someoneErasedIsTakenOutOfTheDraft() {
        KvellTestMove.meet();
        Map<String, Object> answers = namingAna();
        KvellTestMove.answer(answers);
        KvellAccessNow.atInTest = Datetime.now().addDays(20);
        Test.startTest(); // its own count of queries
        eraseAna();
        KvellAccessNow.atInTest = null;
        Kvell_Move__c row = KvellTestMove.row();
        Assert.isFalse(row.Answers__c.contains('Ana Example'), row.Answers__c);
        Assert.isTrue(row.Answers__c.contains('Former teacher School') && row.Answers__c.contains('Rooms of Former teacher'), row.Answers__c);
        KvellTestMove.refused(
            'shown', 'Something changed since you read this. Please look at it again.' + NOTHING_SAVED,
            KvellTestMove.sent(new Map<String, Object>{ 'do' => 'answer', 'answers' => answers, 'draft' => 1 }), 'the tab behind'
        );
        Test.stopTest();
    }

    // Erased while the yes is being carried out, they are in none of what the switch then writes.
    @IsTest
    static void someoneErasedDuringTheHoldIsInNoAccessRecord() {
        KvellTestMove.meet();
        KvellTestMove.answer(namingAna());
        KvellTestMove.ok(KvellTestMove.yes(), 'the yes');
        Test.startTest(); // its own count of queries
        eraseAna();
        KvellTestMove.switchNow();
        List<Object> all = new List<Object>{ KvellAccessStore.read() };
        for (Kvell_Access_Entry__c entry : [SELECT Body__c FROM Kvell_Access_Entry__c]) all.add(entry.Body__c);
        String text = JSON.serialize(all);
        Assert.isFalse(text.contains('Ana Example'), 'neither the records nor their first entries');
        Assert.isTrue(text.contains('Rooms of Former teacher'), 'which have the title as the erasure left it');
        Test.stopTest();
    }

    // While the switch has the record, or when the center was moved over as it waited, an erasure is refused, in words, with nothing erased.
    @IsTest
    static void anErasureWaitsForTheSwitch() {
        KvellTestMove.meet();
        KvellAccessStore.movedOver(); // read before the switch
        KvellTestAccess.moveOverMeanwhile();
        for (Boolean busy : new List<Boolean>{ true, false }) {
            KvellAccessStore.moved = false;
            KvellMove.busyInTest = busy;
            try {
                KvellMove.holdForErasing();
                Assert.fail('it went on by the old rules');
            } catch (KvellDoor.RefusalException e) {
                Assert.areEqual('Access is being moved just now. Please try again in a few minutes. Nothing was erased.', e.getMessage(), 'busy: ' + busy);
            }
        }
    }

    // Two tabs: the second is told, and what the first kept stays. Only what an answer may hold is kept.
    @IsTest
    static void anotherTabsAnswersAreNotWrittenOver() {
        KvellTestMove.meet();
        Map<String, Object> answers = usual();
        answers.put('Something', 'else');
        KvellTestMove.answer(answers);
        KvellTestMove.refused(
            'shown', 'Something changed since you read this. Please look at it again.' + NOTHING_SAVED,
            KvellTestMove.sent(new Map<String, Object>{ 'do' => 'answer', 'answers' => new Map<String, Object>(), 'draft' => 0 }), 'the tab behind'
        );
        Map<String, Object> page = KvellTestMove.page();
        Assert.areEqual(1, page.get('draft'), 'the number went up once');
        Assert.areEqual(new Set<String>{ 'Keep', 'Supers', 'Name' }, ((Map<String, Object>) page.get('answers')).keySet(), 'and only answers are kept');
        Assert.areEqual(new List<Object>(), page.get('ask'), 'nothing is left to answer');
    }

    // ACCESS-74: A reason that isn't true, though it is well formed, is a difference nobody can explain: a yes is stopped, with a support code.
    @IsTest
    static void aDifferenceNobodyCanExplainStopsTheYes() {
        KvellTestMove.meet();
        KvellTestMove.answer(usual());
        List<Object> all = (List<Object>) JSON.deserializeUntyped(KvellTestMove.row().Body_1__c);
        List<Object> lines = (List<Object>) all[2];
        for (Integer i = 0; i < lines.size(); i++) {
            // Sam, who isn't a holder, is said to open everything by the old permission.
            if (((List<Object>) ((List<Object>) all[1])[i])[0] == KvellTestMove.idOf('Sam')) lines[i] = '111';
        }
        KvellTestMove.tamper(new Kvell_Move__c(Body_1__c = JSON.serialize(all)));
        Integer logs = [SELECT COUNT() FROM Kvell_Support_Log__c];
        Map<String, Object> answer = KvellTestMove.yes();
        Assert.areEqual('unexplained', answer.get('why'), String.valueOf(answer));
        Assert.areEqual('problem', answer.get('kind'), 'a problem');
        String message = (String) answer.get('message');
        Assert.isTrue(message.startsWith('Kvell can\'t explain a difference, so nothing was moved. For support: '), message);
        Assert.areEqual(logs + 1, [SELECT COUNT() FROM Kvell_Support_Log__c], 'and what it was is kept for support');
        KvellTestMove.assertNotMoved('unexplained');
    }

    // Someone in the queue would open every department: a yes waits until it is empty.
    @IsTest
    static void aQueueWithSomeoneInItStopsTheYes() {
        KvellTestMove.meet();
        KvellTestMove.answer(usual());
        Id queue = KvellTestAccess.queue();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new GroupMember(GroupId = queue, UserOrGroupId = KvellTestMove.people.get('Sam').Id);
        }
        Assert.areEqual('hasPeople', ((Map<String, Object>) KvellTestMove.page().get('salesforce')).get('queue'), 'the page says so');
        KvellTestMove.refused('queueHasPeople', 'Someone is in the Kvell Departments queue in Salesforce. Take them out first.' + NOTHING_MOVED, KvellTestMove.yes(), 'a yes');
    }

    // ---------- a yes, and something changed since it was read ----------

    /** Answered and said yes to. The job is still to come. */
    private static void sayYes() {
        KvellTestMove.meet();
        KvellTestMove.answer(usual());
        KvellTestMove.ok(KvellTestMove.yes(), 'the yes');
        Assert.areEqual('holding', KvellTestMove.page().get('stage'), 'it is being moved');
        Assert.areEqual(new List<String>{ 'look' }, KvellMove.askedInTest, 'by the job that looks again');
    }

    /** The job runs, stops, and says that something changed; the answers are kept, and what it found is the page's. */
    private static void assertStopsAsChanged(String what) {
        Test.startTest(); // its own count of queries
        KvellTestMove.workOne();
        Assert.areEqual('shown', KvellTestMove.stopped(), what);
        KvellTestMove.assertNotMoved(what);
        KvellTestMove.work(); // whether a page can work with what it found
        Assert.areEqual('draft', KvellTestMove.page().get('stage'), what + ': it can be answered again');
        Assert.areEqual(1, KvellTestMove.row().Draft_Number__c.intValue(), what + ': with the answers there were');
        Test.stopTest();
    }

    // ACCESS-74: someone chosen since the look is a difference nobody confirmed.
    @IsTest
    static void someoneChosenSinceStopsIt() {
        sayYes();
        KvellTestMove.choose('Sam', 'Cedar');
        assertStopsAsChanged('someone gained a location');
        Assert.isTrue(KvellTestMove.opens(KvellTestMove.page()).contains('Cedar Sam chosen > letIn'), 'and the page shows it');
    }

    @IsTest
    static void someoneNoLongerChosenStopsIt() {
        sayYes();
        delete [SELECT Id FROM Kvell_Center__Share WHERE ParentId = :KvellTestMove.places.get('Birch') AND RowCause = 'Chosen__c'];
        assertStopsAsChanged('someone lost a location');
    }

    @IsTest
    static void aLocationRenamedStopsIt() {
        sayYes();
        update new Kvell_Center__c(Id = KvellTestMove.places.get('Birch'), Name = 'Birch Changed');
        assertStopsAsChanged('a location renamed');
    }

    @IsTest
    static void aLocationAddedInSalesforceStopsIt() {
        sayYes();
        KvellTestLocations.forPeopleChosen('Elm Example', KvellTestAccess.ZONE);
        assertStopsAsChanged('a location added past Kvell\'s own screens');
    }

    @IsTest
    static void theOldPermissionTakenSinceStopsIt() {
        sayYes();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            delete [SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = :KvellTestMove.people.get('Casey').Id AND PermissionSet.Name = 'Kvell_Overseer'];
        }
        assertStopsAsChanged('the old permission taken');
    }

    @IsTest
    static void someoneFrozenSinceStopsIt() {
        sayYes();
        freeze('Dana');
        assertStopsAsChanged('someone frozen');
    }

    @IsTest
    static void someonePutInTheQueueSinceStopsIt() {
        sayYes();
        Id queue = KvellTestAccess.queue();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert new GroupMember(GroupId = queue, UserOrGroupId = KvellTestMove.people.get('Sam').Id);
        }
        Test.startTest(); // its own count of queries
        KvellTestMove.workOne();
        Assert.areEqual('queueHasPeople', KvellTestMove.stopped(), 'said once the job has found it');
        KvellTestMove.assertNotMoved('someone in the queue');
        Test.stopTest();
    }

    // ACCESS-73: The runner's own rights are asked again as it is moved.
    @IsTest
    static void aRunnerWhoIsNoneAnyMoreMovesNothing() {
        sayYes();
        System.runAs(new User(Id = UserInfo.getUserId())) {
            update new User(Id = KvellTestMove.people.get('Riley').Id, ProfileId = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1].Id);
        }
        Test.startTest(); // its own count of queries
        KvellTestMove.workOne();
        KvellTestMove.assertNotMoved('no longer theirs');
        Assert.isTrue(KvellTestMove.row().Stopped__c.contains('"notYours"'), KvellTestMove.row().Stopped__c);
        Test.stopTest();
    }

    // ACCESS-73: The same of one frozen since: it stops before anything is worked out.
    @IsTest
    static void aRunnerFrozenSinceMovesNothing() {
        sayYes();
        freeze('Riley');
        Test.startTest(); // its own count of queries
        KvellTestMove.workOne();
        KvellTestMove.assertNotMoved('frozen');
        Assert.isTrue(KvellTestMove.row().Stopped__c.contains('"notYours"'), KvellTestMove.row().Stopped__c);
        Test.stopTest();
    }

    // ---------- the hold ----------

    private static Map<String, Object> inSetup(String first, String place, Map<String, Object> step) {
        KvellTestMove.fresh();
        Map<String, Object> answer;
        System.runAs(KvellTestMove.people.get(first)) {
            answer = KvellController.applyChange(JSON.serialize(new Map<String, Object>{
                'label' => 'A change', 'area' => 'Setup', 'action' => 'Changed', 'seen' => JSON.serialize(Datetime.now().addMinutes(1)).replace('"', ''),
                'location' => KvellTestMove.places.get(place), 'steps' => new List<Object>{ step }
            }));
        }
        return answer;
    }

    private static Map<String, Object> choosing(String first) {
        return new Map<String, Object>{ 'op' => 'whoOpens', 'o' => 'Kvell_Center__c', 'id' => KvellTestMove.places.get('Birch'), 'name' => 'Birch Example', 'add' => KvellTestMove.idOf(first) };
    }

    private static Map<String, Object> removing() {
        return new Map<String, Object>{ 'op' => 'removeLocation', 'o' => 'Kvell_Center__c', 'id' => KvellTestMove.places.get('Cedar'), 'name' => 'Cedar Example' };
    }

    private static Map<String, Object> adding() {
        return new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Center__c', 'ref' => 'c', 'name' => 'Elm Example', 'fields' => new Map<String, Object>{
            'Name' => 'Elm Example', 'Open_Time__c' => '07:00', 'Close_Time__c' => '18:00', 'Open_Weekdays__c' => 'Monday', 'Time_Zone__c' => KvellTestAccess.ZONE
        } };
    }

    // While it is being moved nobody changes who opens a location, adds one or removes one; a room can be changed, and a second yes can't be said. After 30 minutes the hold counts for nothing.
    @IsTest
    static void theHoldStopsThreeChangesForHalfAnHour() {
        sayYes();
        for (Map<String, Object> step : new List<Map<String, Object>>{ choosing('Sam'), removing(), adding() }) {
            Map<String, Object> no = inSetup('Oakley', step.get('op') == 'whoOpens' ? 'Birch' : 'Cedar', step);
            Assert.areEqual(false, no.get('ok'), String.valueOf(step));
            Assert.areEqual(KvellMove.BEING_MOVED, no.get('message'), String.valueOf(step));
        }
        Map<String, Object> room = new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Room__c', 'ref' => 'r', 'name' => 'Toddlers 1', 'fields' => new Map<String, Object>{ 'Name' => 'Toddlers 1', 'Active__c' => true, 'Child_Count__c' => 8 } };
        Test.startTest(); // its own count of queries
        Map<String, Object> planned = inSetup('Blake', 'Cedar', room);
        Assert.areEqual(true, planned.get('ok'), 'planning goes on: ' + planned);
        for (Map<String, Object> change : new List<Map<String, Object>>{ KvellTestMove.doing('look'), new Map<String, Object>{ 'do' => 'answer', 'answers' => usual(), 'draft' => 1 } }) {
            KvellTestMove.refused('holding', 'It\'s being moved now.' + NOTHING_SAVED, KvellTestMove.sent(change), 'a change to the draft');
        }
        KvellTestMove.refused('holding', 'It\'s being moved now.' + NOTHING_MOVED, KvellTestMove.sent(new Map<String, Object>{ 'do' => 'yes', 'mark' => 'any' }), 'a second yes');
        Assert.areEqual('It\'s being moved now. Nothing was changed.', refusalOf('Morgan', true), 'nor can another take over');

        KvellAccessNow.atInTest = Datetime.now().addMinutes(31);
        Map<String, Object> chosen = inSetup('Oakley', 'Birch', choosing('Sam'));
        Assert.areEqual(true, chosen.get('ok'), 'let go after 30 minutes: ' + chosen);
        Assert.areEqual('draft', KvellTestMove.page().get('stage'), 'it is a draft again');
        Assert.areEqual('ranOut', KvellTestMove.stopped(), 'and says why');
        Test.stopTest();
    }

    // The job of a yes whose hold ran out moves nothing, and neither does an older one that Salesforce runs late.
    @IsTest
    static void aLateJobMovesNothing() {
        sayYes();
        String old = KvellTestMove.row().Asked__c;
        KvellMove.askedInTest.clear();
        KvellAccessNow.atInTest = Datetime.now().addMinutes(31);
        Test.startTest(); // its own count of queries
        KvellTestMove.ok(KvellTestMove.yes(), 'a second yes');
        Assert.areNotEqual(old, KvellTestMove.row().Asked__c, 'has an id of its own');
        KvellTestMove.work('look', old);
        Assert.areEqual('holding', KvellTestMove.row().Stage__c, 'the first job ends without a word');
        KvellTestMove.assertNotMoved('the older job');
        KvellAccessNow.atInTest = Datetime.now().addMinutes(62);
        KvellTestMove.workOne();
        KvellTestMove.assertNotMoved('a job after its hold');
        Assert.areEqual('ranOut', KvellTestMove.stopped(), 'and it says so');
        Test.stopTest();
    }

    // One of the three that waited while the center was moved is refused too, in the same words; so is one that couldn't wait long enough.
    @IsTest
    static void oneThatWaitedOutTheSwitchIsRefused() {
        KvellTestMove.meet();
        Assert.isFalse(KvellAccessStore.movedOver(), 'read before the switch');
        KvellTestAccess.moveOverMeanwhile();
        for (Boolean busy : new List<Boolean>{ false, true }) {
            KvellAccessStore.moved = false;
            KvellMove.busyInTest = busy;
            try {
                KvellMove.refuseWhileMoving();
                Assert.fail('it went on by the old rules');
            } catch (KvellDoor.RefusalException e) {
                Assert.areEqual(KvellMove.BEING_MOVED, e.getMessage(), 'busy: ' + busy);
            }
        }
    }

    // ---------- what it costs a center with no move ----------

    /** Takes the move away, as in a center that never had one. */
    private static void withNoMove() {
        KvellTestMove.meet();
        Kvell_Move__c row = KvellTestMove.row();
        KvellMove.pastInTest = true;
        delete row;
        KvellMove.pastInTest = false;
        KvellMove.lookups = 0;
    }

    // By way of the door: a load looks for a move once, and so does choosing who opens a location; a change to a room never does.
    @IsTest
    static void aLoadAndAChoiceLookForAMoveOnce() {
        withNoMove();
        System.runAs(KvellTestMove.people.get('Oakley')) {
            KvellController.loadCenter(KvellTestLocations.MONDAY, KvellTestLocations.MONDAY.addDays(4), KvellTestMove.places.get('Maple'), null);
        }
        Assert.areEqual(1, KvellMove.lookups, 'a load');
        Test.startTest(); // its own count of queries
        Map<String, Object> room = new Map<String, Object>{ 'op' => 'create', 'o' => 'Kvell_Room__c', 'ref' => 'r', 'name' => 'Toddlers 1', 'fields' => new Map<String, Object>{ 'Name' => 'Toddlers 1', 'Active__c' => true, 'Child_Count__c' => 8 } };
        Assert.areEqual(true, inSetup('Blake', 'Cedar', room).get('ok'), 'a room is added');
        Assert.areEqual(1, KvellMove.lookups, 'and looks for none');
        Assert.areEqual(true, inSetup('Oakley', 'Birch', choosing('Sam')).get('ok'), 'someone is chosen');
        Assert.areEqual(2, KvellMove.lookups, 'once');
        Test.stopTest();
    }

    // The same for a location added, one removed, and a person erased.
    @IsTest
    static void addingRemovingAndErasingLookForAMoveOnce() {
        withNoMove();
        namingAna();
        Assert.areEqual(true, inSetup('Oakley', 'Cedar', adding()).get('ok'), 'a location is added');
        Assert.areEqual(1, KvellMove.lookups, 'once');
        inSetup('Oakley', 'Cedar', removing()); // in one call or more: this is the first
        Assert.areEqual(2, KvellMove.lookups, 'once for a location removed');
        Test.startTest(); // its own count of queries
        eraseAna();
        Assert.areEqual(3, KvellMove.lookups, 'and once for a person erased');
        Test.stopTest();
    }

    // Each look for one is one small query, and nothing more when there is none.
    @IsTest
    static void aCenterWithNoMovePaysOneQuery() {
        withNoMove();
        KvellAccessStore.movedOver(); // which every load and save asks already, once
        Integer before = Limits.getQueries();
        Assert.isFalse(KvellMove.isShown(), 'a load');
        Assert.areEqual(1, Limits.getQueries() - before, 'one');
        before = Limits.getQueries();
        KvellMove.refuseWhileMoving();
        Assert.areEqual(1, Limits.getQueries() - before, 'one');
        before = Limits.getQueries();
        KvellMove.holdForErasing();
        Assert.areEqual(1, Limits.getQueries() - before, 'one');
        Map<String, Object> page;
        System.runAs(KvellTestMove.people.get('Oakley')) {
            page = KvellController.loadCenter(KvellTestLocations.MONDAY, KvellTestLocations.MONDAY.addDays(4), KvellTestMove.places.get('Maple'), null);
        }
        Assert.isFalse(page.containsKey('move'), 'and a load is as it was');
    }
}
