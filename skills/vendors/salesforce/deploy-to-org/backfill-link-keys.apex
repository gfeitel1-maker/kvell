// Fills the Unique Key on links made before Kvell filled it (DATA-8): a room's age groups
// ("roomId:ageGroupId") and a special day's rooms ("specialDayId:roomId").
// Run once, after the deploy that added the key: see SKILL.md. Safe to run again; it only fills
// blank keys. A link that is a copy of another (same two records) is left blank and listed: the
// oldest link of each pair gets the key, and the next save of that room or special day in Kvell
// removes the copy (DATA-6).
// Run with: sf apex run --target-org kvell --file skills/vendors/salesforce/deploy-to-org/backfill-link-keys.apex

Set<String> taken = new Set<String>();
List<SObject> toFill = new List<SObject>();
List<String> copies = new List<String>();

for (Kvell_Room_Age_Group__c link : [SELECT Unique_Key__c FROM Kvell_Room_Age_Group__c WHERE Unique_Key__c != null]) {
    taken.add(link.Unique_Key__c);
}
for (Kvell_Room_Age_Group__c link : [
    SELECT Id, Room__c, Age_Group__c FROM Kvell_Room_Age_Group__c WHERE Unique_Key__c = null ORDER BY Id
]) {
    String key = link.Room__c + ':' + link.Age_Group__c;
    if (taken.contains(key)) {
        copies.add('Room age group ' + link.Id + ' copies ' + key);
    } else {
        taken.add(key);
        link.Unique_Key__c = key;
        toFill.add(link);
    }
}

for (Kvell_Special_Day_Room__c link : [SELECT Unique_Key__c FROM Kvell_Special_Day_Room__c WHERE Unique_Key__c != null]) {
    taken.add(link.Unique_Key__c);
}
for (Kvell_Special_Day_Room__c link : [
    SELECT Id, Special_Day__c, Room__c FROM Kvell_Special_Day_Room__c WHERE Unique_Key__c = null ORDER BY Id
]) {
    String key = link.Special_Day__c + ':' + link.Room__c;
    if (taken.contains(key)) {
        copies.add('Special day room ' + link.Id + ' copies ' + key);
    } else {
        taken.add(key);
        link.Unique_Key__c = key;
        toFill.add(link);
    }
}

// Each link saved on its own merits (allOrNone false): one refused, for example because another
// admin made the same link meanwhile, is listed instead of stopping the run.
Integer filled = 0;
List<Database.SaveResult> results = Database.update(toFill, false);
for (Integer i = 0; i < results.size(); i++) {
    if (results[i].isSuccess()) {
        filled++;
    } else {
        copies.add('Not filled ' + toFill[i].Id + ': ' + results[i].getErrors()[0].getMessage());
    }
}

System.debug(LoggingLevel.WARN, 'Keys filled: ' + filled);
System.debug(LoggingLevel.WARN, 'Copies left blank: ' + copies.size());
for (String line : copies) {
    System.debug(LoggingLevel.WARN, line);
}
