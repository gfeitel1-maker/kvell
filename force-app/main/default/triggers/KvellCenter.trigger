/** DATA-41: a location with teachers or rooms can't be deleted. */
trigger KvellCenter on Kvell_Center__c (before delete) {
    KvellLocations.keep(Trigger.old);
}
