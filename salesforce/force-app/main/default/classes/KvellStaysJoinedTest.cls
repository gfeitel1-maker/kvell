/**
 * Keeps a version of Kvell that doesn't know a person may have several jobs (docs/engineering/access-one-person.md) out of an org where
 * someone is joined: it would let one job's ID number change alone, and erase someone who still has another job. As KvellStaysMovedTest, which
 * can't say this itself: a version from between the two holds a KvellStaysMovedTest of its own, which would take this one's place. Such a
 * version doesn't hold this class and doesn't delete it, so Salesforce runs it with the rest of that version's tests and refuses the deploy.
 *
 * It names only the object that says who is joined, and no class of Kvell's, so that it goes on compiling beside an older version.
 */
@IsTest
private class KvellStaysJoinedTest {
    /** What must ask, and what asking looks like in its text. */
    private static final Set<String> MUST_ASK = new Set<String>{ 'KvellDoor', 'KvellErase', 'KvellEraseElsewhere' };
    private static final String ASKS = 'KvellPersonJobs.isJoined(';

    @IsTest(SeeAllData=true)
    static void whatChangesOrErasesATeacherHereKnowsThatOnePersonMayHaveSeveralJobs() {
        Boolean isAnyoneJoined = ![SELECT Id FROM Kvell_Person_Job__c WITH SYSTEM_MODE LIMIT 1].isEmpty();
        List<String> without = dontAsk(textsHere());
        Assert.isTrue(!isAnyoneJoined || without.isEmpty(),
            'Someone here has several jobs, and this version of Kvell doesn\'t know that one person may (' + String.join(without, ', ') + '). Send a newer Kvell instead. Nothing was changed.');
    }

    /**
     * The check itself, which must be able to fail, on made-up texts: this runs beside an older version too, which may be there while nothing
     * is at risk. That this version asks is held by salesforce/metadata.test.js.
     */
    // DATA-74
    @IsTest
    static void anOlderVersionIsFoundAndOneThatAsksIsNot() {
        Assert.isTrue(textsHere().get('KvellErase').contains('class KvellErase'), 'the text of what is here can be read');
        Map<String, String> older = new Map<String, String>();
        for (String name : MUST_ASK) older.put(name, 'class ' + name + ' { ' + ASKS + ' }');
        Assert.areEqual(new List<String>(), dontAsk(older), 'one that asks');
        older.put('KvellErase', '/** KvellPersonJobs.isJoined(t) */ public with sharing class KvellErase {} /' + '/ KvellPersonJobs.isJoined(t)');
        Assert.areEqual(new List<String>{ 'KvellErase' }, dontAsk(older), 'a comment asks nothing');
        older.remove('KvellDoor');
        Assert.areEqual(new List<String>{ 'KvellDoor', 'KvellErase' }, dontAsk(older), 'nor does one that isn\'t there');
    }

    /** The text of each, as it is in this org while the tests run. */
    private static Map<String, String> textsHere() {
        Map<String, String> found = new Map<String, String>();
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
