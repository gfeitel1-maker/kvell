/** KIND-8, KIND-9: a location's department sheet, with a made-up one ("zorps"). */
@IsTest
private class KvellSheetsTest {
    private static Kvell_Center__c location(String sheet) {
        return new Kvell_Center__c(
            Name = 'Cedar Test Center', Sheet__c = sheet, Time_Zone__c = 'America/New_York', Open_Time__c = Time.newInstance(7, 0, 0, 0),
            Close_Time__c = Time.newInstance(18, 0, 0, 0), Open_Weekdays__c = 'Monday;Tuesday'
        );
    }

    @IsTest
    static void aLocationKeepsItsSheetOnceItHasRoomsOrTeachers() {
        KvellSheets.shipped.add('zorps');
        Kvell_Center__c made = location('');
        insert made;
        made.Sheet__c = 'zorps'; // empty, so it may still be given one
        update made;
        insert new Kvell_Room__c(Name = 'Plim 1', Center__c = made.Id, Child_Count__c = 4);
        update new Kvell_Center__c(Id = made.Id, Name = 'Cedar Test Center 2'); // anything else still saves
        Database.SaveResult result = Database.update(new Kvell_Center__c(Id = made.Id, Sheet__c = null), false);
        Assert.isFalse(result.isSuccess(), 'a location with a room keeps its sheet');
        Assert.areEqual('This location has rooms or teachers, so its department sheet can\'t be changed. Nothing was saved.', result.getErrors()[0].getMessage());
    }

    @IsTest
    static void anUnknownSheetIsRefused() {
        Database.SaveResult result = Database.insert(location('plim'), false);
        Assert.isFalse(result.isSuccess(), 'never taken for early childhood');
        Assert.areEqual(KvellSheets.UNKNOWN, result.getErrors()[0].getMessage());
    }
}
