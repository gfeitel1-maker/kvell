/**
 * The one save that moves a center over to People and access (KvellMove, by way of KvellMoveLook; docs/engineering/access-move.md, "The
 * switch"): all of it or none, once, and nobody shut out before the tidying. Every test begins with Riley's move open and looked at.
 * Every name is invented.
 */
@IsTest
private class KvellMoveSwitchTest {
    @TestSetup
    static void aCenterWithItsMoveOpen() {
        KvellTestMove.makeUsual();
        Test.startTest(); // its own count of queries
        KvellTestMove.openAndLook();
        Test.stopTest();
    }

    private static List<Object> entries() {
        List<Object> found = new List<Object>();
        for (Kvell_Access_Entry__c one : [SELECT Body__c FROM Kvell_Access_Entry__c ORDER BY Seq__c]) found.add(JSON.deserializeUntyped(one.Body__c));
        return found;
    }

    /** Who owns each location, its box, and every share of it. */
    private static String hands() {
        return JSON.serialize(new List<Object>{
            [SELECT Id, OwnerId, Only_People_Chosen__c FROM Kvell_Center__c ORDER BY Id], [SELECT ParentId, UserOrGroupId, RowCause, AccessLevel FROM Kvell_Center__Share ORDER BY Id]
        });
    }

    // The yes, the second look and the switch: who has access, the first entries, a line for each location, and the kept comparison, in one save. No location changes hands yet.
    @IsTest
    static void aYesMovesTheCenterOverInOneSave() {
        KvellTestMove.meet();
        KvellTestMove.answer(KvellTestMove.usual());
        KvellTestMove.ok(KvellTestMove.yes(), 'the yes');
        String hands = hands();
        KvellTestMove.assertNotMoved('a yes alone');
        Test.startTest(); // its own count of queries
        KvellTestMove.workOne();
        Kvell_Move__c row = KvellTestMove.row();
        Assert.areEqual('moved', row.Stage__c, 'moved over: ' + row.Stopped__c);
        Assert.areEqual(new List<String>{ 'schedule' }, KvellMove.askedInTest, 'and the rest is asked for');
        Assert.areEqual(hands, hands(), 'no owner, box or share has changed');
        Assert.isFalse(row.Answers__c.contains('Example Center'), 'the words typed are kept only where an erasure looks');

        KvellTestAccess.assertCopied(true, 'the switch');
        Map<String, Object> center = KvellAccessStore.read();
        Assert.areEqual(KvellTestAccess.ZONE, center.get('zone'), 'the center\'s zone');
        Set<String> supers = new Set<String>();
        for (Map<String, Object> user : KvellMay.records(center.get('users'))) if (user.get('Super') == true) supers.add(KvellTestMove.first(user.get('Id')));
        Assert.areEqual(new Set<String>{ 'Oakley', 'Casey' }, supers, 'its super admins');
        List<Object> first = entries();
        List<String> whats = new List<String>();
        for (Object one : first) {
            whats.add((String) ((Map<String, Object>) one).get('What'));
            Assert.areEqual(KvellTestMove.idOf('Riley'), ((Map<String, Object>) one).get('By'), 'by whoever runs the account');
        }
        Assert.areEqual(new List<String>{ 'moved', 'named', 'named' }, whats, 'the first entries');
        List<Kvell_Change__c> lines = [SELECT Center__c, Label__c, Area__c, CreatedById FROM Kvell_Change__c WHERE Group__c = :KvellMove.GROUP_ID];
        Assert.areEqual(3, lines.size(), 'a line for each location');
        for (Kvell_Change__c line : lines) {
            Assert.areEqual(KvellMove.LINE, line.Label__c, 'its words');
            Assert.areEqual('Setup', line.Area__c, 'where it is shown');
            Assert.areEqual(KvellTestMove.idOf('Riley'), (String) line.CreatedById, 'by whom');
        }

        // Everyone opens by the question what they opened before, and the check says so.
        Map<String, Object> page = KvellTestMove.page();
        Assert.areEqual('moved', page.get('stage'), 'with tidying left');
        Assert.areEqual(new Set<String>{
            'Maple Dana inCharge = inCharge', 'Maple Blake inCharge = inCharge', 'Maple Sam inCharge = inCharge', 'Birch Dana letIn = letIn', 'Cedar Blake inCharge = inCharge', 'Maple Oakley above = above',
            'Maple Casey above = above', 'Birch Oakley above = above', 'Birch Casey above = above', 'Cedar Oakley above = above', 'Cedar Casey above = above'
        }, KvellTestMove.checked(page), 'who was to open each, and who does');
        Test.stopTest();
    }

    // ACCESS-75: A save that fails at its very end leaves nothing of the switch, says so, and can be said yes to again.
    @IsTest
    static void aSwitchThatFailsKeepsNothing() {
        KvellTestMove.meet();
        KvellTestMove.answer(KvellTestMove.usual());
        KvellTestMove.ok(KvellTestMove.yes(), 'the yes');
        KvellMove.failInTest = true;
        Test.startTest(); // its own count of queries
        KvellTestMove.workOne();
        KvellMove.failInTest = false;
        KvellTestMove.assertNotMoved('a switch that failed');
        Assert.isFalse(KvellAccessStore.movedOver(), 'nor is it remembered as moved');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Move__c WHERE Copy_Place__c != null], 'nor is there a copy');
        Assert.isTrue(KvellMove.askedInTest.isEmpty(), 'nothing is tidied');
        Map<String, Object> salesforce = (Map<String, Object>) KvellTestMove.page().get('salesforce');
        Map<String, Object> stopped = (Map<String, Object>) salesforce.get('stopped');
        Assert.areEqual('notKept', stopped.get('why'), 'why');
        Assert.areEqual('Kvell couldn\'t keep who has access, so nothing was moved.', stopped.get('message'), 'in words');
        KvellTestMove.ok(KvellTestMove.yes(), 'yes again');
        Test.stopTest();
    }

    // Once moved over it can't be moved again: every change of the draft is refused, so is opening one, and the job run twice does nothing.
    @IsTest
    static void aCenterIsMovedOverOnce() {
        KvellTestMove.meet();
        KvellTestMove.move(KvellTestMove.usual());
        String asked = KvellTestMove.row().Asked__c;
        Integer entries = [SELECT COUNT() FROM Kvell_Access_Entry__c];
        for (Map<String, Object> change : new List<Map<String, Object>>{
            KvellTestMove.doing('look'), KvellTestMove.doing('add'), new Map<String, Object>{ 'do' => 'answer', 'answers' => new Map<String, Object>(), 'draft' => 1 }
        }) KvellTestMove.refused('moved', 'This center is moved over already. Nothing was saved.', KvellTestMove.sent(change), String.valueOf(change));
        KvellTestMove.refused('moved', 'This center is moved over already. Nothing was moved.', KvellTestMove.sent(new Map<String, Object>{ 'do' => 'yes', 'mark' => 'any' }), 'a yes');
        for (String first : new List<String>{ 'Riley', 'Morgan' }) {
            KvellTestMove.fresh();
            System.runAs(KvellTestMove.people.get(first)) {
                try {
                    KvellMove.takeOver();
                    Assert.fail(first + ' opened another');
                } catch (KvellMove.RefusedException e) {
                    Assert.areEqual('This center is moved over already. Nothing was changed.', e.getMessage(), first);
                }
            }
        }
        KvellMove.askedInTest.clear();
        Test.startTest(); // its own count of queries
        KvellTestMove.work('look', asked);
        Assert.areEqual('moved', KvellTestMove.row().Stage__c, 'as it was');
        Assert.areEqual(entries, [SELECT COUNT() FROM Kvell_Access_Entry__c], 'and nothing is added');
        Assert.isTrue(KvellMove.askedInTest.isEmpty(), 'nor started');
        Test.stopTest();
    }

    // ACCESS-75: Between the switch and the tidying an owner with no share of their own saves their location's settings, and still opens it.
    @IsTest
    static void anOwnerWithNoShareSavesBeforeTheTidying() {
        KvellTestMove.meet();
        KvellTestMove.move(KvellTestMove.usual());
        Id cedar = KvellTestMove.places.get('Cedar');
        User blake = KvellTestMove.people.get('Blake');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Center__Share WHERE ParentId = :cedar AND UserOrGroupId = :blake.Id AND RowCause != 'Owner'], 'only owning it shows it to him');
        Test.startTest(); // its own count of queries
        KvellTestMove.fresh();
        Map<String, Object> answer;
        System.runAs(blake) {
            answer = KvellController.applyChange(JSON.serialize(new Map<String, Object>{
                'label' => 'Hours', 'area' => 'Setup', 'action' => 'Changed', 'seen' => JSON.serialize(Datetime.now().addMinutes(1)).replace('"', ''), 'location' => cedar,
                'steps' => new List<Object>{ new Map<String, Object>{ 'op' => 'update', 'o' => 'Kvell_Center__c', 'id' => cedar, 'name' => 'Cedar Example', 'fields' => new Map<String, Object>{ 'Close_Time__c' => '17:00' } } }
            }));
        }
        Assert.areEqual(true, answer.get('ok'), String.valueOf(answer));
        Assert.areEqual(blake.Id, [SELECT OwnerId FROM Kvell_Center__c WHERE Id = :cedar].OwnerId, 'it is his still');
        Assert.isTrue(KvellTestAccess.seen(blake).contains('Cedar'), 'and he opens it');
        Test.stopTest();
    }
}
