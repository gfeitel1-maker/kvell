/**
 * ACCESS-44: a location added while another exists starts kept to the people chosen, and one that isn't
 * kept to them is shared with every Kvell admin. DATA-41: one with teachers or rooms can't be deleted.
 */
trigger KvellCenter on Kvell_Center__c (before insert, after insert, after update, before delete) {
    if (Trigger.isDelete) KvellLocations.keep(Trigger.old);
    else if (Trigger.isBefore) KvellLocations.begin(Trigger.new);
    else KvellAccess.share(Trigger.new);
}
