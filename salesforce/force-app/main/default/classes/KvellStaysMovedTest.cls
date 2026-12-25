/**
 * Keeps an older version of Kvell out of an org whose center is moved over to People and access (docs/engineering/access-move.md, "Going
 * back to an older version of Kvell"). It looks at the real org, not at records of its own: when the center there is moved over, it fails
 * unless what decides who opens a location there asks KvellAccessStore. An older checkout doesn't hold this class and doesn't
 * delete it, so Salesforce runs it with the rest of that checkout's tests and refuses the deploy.
 *
 * It names only Salesforce's own objects and the access record, and no class of Kvell's, so that it goes on compiling beside an older version.
 */
@IsTest
private class KvellStaysMovedTest {
    /** What must ask, and what asking looks like in its text. */
    private static final Set<String> MUST_ASK = new Set<String>{ 'KvellCenter', 'KvellLocations', 'KvellAccess' };
    private static final String ASKS = 'KvellAccessStore.movedOver()';

    @IsTest(SeeAllData=true)
    static void whatDecidesWhoOpensALocationHereKnowsThatTheCenterIsMovedOver() {
        Boolean isMoved = ![SELECT Id FROM Kvell_Access__c WITH SYSTEM_MODE LIMIT 1].isEmpty() || ![SELECT Id FROM Kvell_Access_Entry__c WITH SYSTEM_MODE LIMIT 1].isEmpty();
        List<String> without = dontAsk(textsHere());
        Assert.isTrue(!isMoved || without.isEmpty(),
            'This center is moved over to People and access, and this version of Kvell doesn\'t know that (' + String.join(without, ', ') + '). Send a newer Kvell instead. Nothing was changed.');
    }

    /**
     * The check itself, which must be able to fail, on made-up texts: this runs beside an older version too, which may be there while nothing
     * is at risk. That this version asks is held by salesforce/metadata.test.js.
     */
    // ACCESS-76
    @IsTest
    static void anOlderVersionIsFoundAndOneThatAsksIsNot() {
        Assert.isTrue(textsHere().get('KvellLocations').contains('class KvellLocations'), 'the text of what is here can be read');
        Map<String, String> older = new Map<String, String>();
        for (String name : MUST_ASK) older.put(name, 'class ' + name + ' { ' + ASKS + ' }');
        Assert.areEqual(new List<String>(), dontAsk(older), 'one that asks');
        older.put('KvellLocations', '/** KvellAccessStore.movedOver() */ public with sharing class KvellLocations {} /' + '/ KvellAccessStore.movedOver()');
        Assert.areEqual(new List<String>{ 'KvellLocations' }, dontAsk(older), 'a comment asks nothing');
        older.remove('KvellCenter');
        Assert.areEqual(new List<String>{ 'KvellCenter', 'KvellLocations' }, dontAsk(older), 'nor does one that isn\'t there');
    }

    /** The text of each, as it is in this org while the tests run. */
    private static Map<String, String> textsHere() {
        Map<String, String> found = new Map<String, String>();
        for (ApexTrigger t : [SELECT Name, Body FROM ApexTrigger WHERE Name IN :MUST_ASK WITH SYSTEM_MODE]) found.put(t.Name, t.Body);
        for (ApexClass c : [SELECT Name, Body FROM ApexClass WHERE Name IN :MUST_ASK WITH SYSTEM_MODE]) found.put(c.Name, c.Body);
        return found;
    }

    private static List<String> dontAsk(Map<String, String> texts) {
        List<String> found = new List<String>();
        for (String name : MUST_ASK) if (!texts.containsKey(name) || !withoutComments(texts.get(name)).contains(ASKS)) found.add(name);
        found.sort();
        return found;
    }

    /** By hand: a regular expression over a long class may be more than Apex allows. */
    private static String withoutComments(String text) {
        List<String> kept = new List<String>();
        String left = text;
        while (left.contains('/*')) {
            kept.add(left.substringBefore('/*'));
            left = left.substringAfter('/*').substringAfter('*/');
        }
        kept.add(left);
        List<String> lines = new List<String>();
        for (String line : String.join(kept, ' ').split('\n')) lines.add(line.substringBefore('//'));
        return String.join(lines, '\n');
    }
}
