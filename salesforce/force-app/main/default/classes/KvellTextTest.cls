// SHOW-178: every cut to fit a field never splits an emoji (Apex's abbreviate cut one in half, saved
// as a broken character; probed on the org). Salesforce counts an emoji as two.
@IsTest
private class KvellTextTest {
    static final String SEED = '\uD83C\uDF31';

    @IsTest
    static void clipKeepsWholeCharacters() {
        Assert.areEqual(SEED.repeat(127), KvellText.clip(SEED.repeat(300), 255), 'never half an emoji at the end');
        Assert.areEqual('x' + SEED, KvellText.clip('x' + SEED.repeat(3), 3), 'a whole emoji is kept');
        Assert.areEqual('short', KvellText.clip('short', 255));
        Assert.isNull(KvellText.clip(null, 5));
        Assert.areEqual(6, KvellText.lengthOf(SEED.repeat(3)));
    }

    @IsTest
    static void shortenIsAbbreviateWithoutHalfAnEmoji() {
        String cut = KvellText.shorten('x' + SEED.repeat(300), 255);
        Assert.areEqual('x' + SEED.repeat(125) + '...', cut, 'never half an emoji before the dots');
        Assert.areEqual(SEED.repeat(127), KvellText.shorten(SEED.repeat(127), 255), 'what fits is kept whole');
        Assert.areEqual('a'.repeat(300).abbreviate(255), KvellText.shorten('a'.repeat(300), 255), 'plain text as abbreviate does');
        Assert.isNull(KvellText.shorten(null, 255));
    }

    // The fields themselves: a history entry's name, as the door saves it.
    @IsTest
    static void aLongNameIsSavedWhole() {
        Kvell_Change__c c = new Kvell_Change__c(Center__c = KvellTestLocations.here(), Label__c = KvellText.shorten('x' + SEED.repeat(300), 255),
            Area__c = 'Setup', Action__c = 'Changed', Records__c = '[]');
        insert c;
        String back = [SELECT Label__c FROM Kvell_Change__c WHERE Id = :c.Id].Label__c;
        Assert.areEqual('x' + SEED.repeat(125) + '...', back, 'saved with no broken character');
    }
}
