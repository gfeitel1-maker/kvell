// Shares every location already there with every Kvell admin, unless it is kept to the people chosen
// (ACCESS-44): Kvell's trigger does it as a location is saved, and these were saved before there was one.
// It names nothing of Kvell's Apex, so it runs before Kvell's classes are there. Safe to run again: it
// only adds what is missing. Anything Salesforce refuses stops it, with nothing shared.
// Run with: sf apex run --target-org kvell --file skills/vendors/salesforce/private-locations/share-locations.apex

Id inside = [SELECT Id FROM Group WHERE Type = 'Organization'].Id; // All Internal Users
String reason = Schema.Kvell_Center__Share.RowCause.Every_Kvell_Admin__c;
Set<Id> there = new Set<Id>();
for (Kvell_Center__Share s : [SELECT ParentId FROM Kvell_Center__Share WHERE RowCause = :reason AND UserOrGroupId = :inside]) there.add(s.ParentId);
List<Kvell_Center__Share> coming = new List<Kvell_Center__Share>();
Integer limited = 0;
for (Kvell_Center__c c : [SELECT Id, Only_People_Chosen__c FROM Kvell_Center__c]) {
    if (c.Only_People_Chosen__c) limited++;
    else if (!there.contains(c.Id)) coming.add(new Kvell_Center__Share(ParentId = c.Id, UserOrGroupId = inside, AccessLevel = 'Edit', RowCause = reason));
}
insert coming;
System.debug('Shared now: ' + coming.size() + '. Shared before: ' + there.size() + '. Kept to the people chosen: ' + limited);
