// Gives every Kvell record that has no location yet the org's one center (D119): see SKILL.md.
// Safe to run again: it only fills blanks. It does nothing unless the org has exactly one center.
// Run with: sf apex run --target-org kvell --file salesforce/skills/add-locations/backfill-locations.apex

List<Kvell_Center__c> centers = [SELECT Id, Name FROM Kvell_Center__c LIMIT 2];
if (centers.size() != 1) {
    System.debug(LoggingLevel.WARN, 'Nothing done: the org must have exactly one center, and has ' + (centers.isEmpty() ? 'none.' : 'more than one.'));
} else {
    Integer filled = 0;
    Integer left = 0;
    Integer deleted = 0;
    List<String> problems = new List<String>();
    for (String o : new List<String>{
        'Kvell_Age_Group__c', 'Kvell_Room__c', 'Kvell_Teacher__c', 'Kvell_Special_Day__c', 'Kvell_Program__c',
        'Kvell_Program_Day__c', 'Kvell_Message_Template__c', 'Kvell_Calendar_Event__c', 'Kvell_Request__c', 'Kvell_Change__c'
    }) {
        // Salesforce changes at most 10,000 records in one run; a second run takes the rest.
        Integer room = 9000 - filled - problems.size();
        List<SObject> blank = room < 1 ? new List<SObject>() : Database.query('SELECT Id FROM ' + o + ' WHERE Center__c = null ORDER BY Id LIMIT ' + room);
        for (SObject r : blank) r.put('Center__c', centers[0].Id);
        // Each record on its own merits: one refused is listed instead of stopping the run.
        List<Database.SaveResult> results = Database.update(blank, false);
        for (Integer i = 0; i < results.size(); i++) {
            if (results[i].isSuccess()) filled++;
            else problems.add('Not filled ' + o + ' ' + blank[i].Id + ': ' + results[i].getErrors()[0].getMessage());
        }
        deleted += Database.countQuery('SELECT COUNT() FROM ' + o + ' WHERE Center__c = null AND IsDeleted = true ALL ROWS');
        left += Database.countQuery('SELECT COUNT() FROM ' + o + ' WHERE Center__c = null');
    }
    System.debug(LoggingLevel.WARN, 'Given to ' + centers[0].Name + ': ' + filled);
    System.debug(LoggingLevel.WARN, 'Still without a location: ' + left);
    System.debug(LoggingLevel.WARN, 'In the recycle bin without a location: ' + deleted);
    for (String line : problems) System.debug(LoggingLevel.WARN, line);
}
