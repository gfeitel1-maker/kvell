/** ACCESS-44: a location added while another exists starts kept to the people chosen. DATA-41: one with teachers or rooms can't be deleted. */
trigger KvellCenter on Kvell_Center__c (before insert, before delete) {
    if (Trigger.isInsert) KvellLocations.begin(Trigger.new);
    else KvellLocations.keep(Trigger.old);
}
