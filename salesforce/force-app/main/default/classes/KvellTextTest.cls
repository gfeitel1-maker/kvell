// SHOW-178: every cut to fit a field counts as Salesforce does, an emoji as one, and never splits
// one (Apex's abbreviate cut one in half, saved as a broken character; probed on the org).
@IsTest
private class KvellTextTest {
    static final String SEED = '🌱';

    @IsTest
    static void clipKeepsWholeCharacters() {
        Assert.areEqual(SEED.repeat(255), KvellText.clip(SEED.repeat(300), 255), '255 emoji are 255 characters');
        Assert.areEqual('x' + SEED.repeat(2), KvellText.clip('x' + SEED.repeat(3), 3), 'never half an emoji');
        Assert.areEqual('short', KvellText.clip('short', 255));
        Assert.isNull(KvellText.clip(null, 5));
        Assert.areEqual(3, KvellText.lengthOf(SEED.repeat(3)));
    }

    @IsTest
    static void shortenIsAbbreviateCountedAsSalesforceCounts() {
        String cut = KvellText.shorten('x' + SEED.repeat(300), 255);
        Assert.areEqual(255, KvellText.lengthOf(cut));
        Assert.areEqual('x' + SEED.repeat(251) + '...', cut, 'never half an emoji before the dots');
        Assert.areEqual(SEED.repeat(255), KvellText.shorten(SEED.repeat(255), 255), 'what fits is kept whole');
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
        Assert.areEqual('x' + SEED.repeat(251) + '...', back, 'saved with no broken character');
    }
}
