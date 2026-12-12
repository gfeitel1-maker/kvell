/**
 * ACCESS-44: a location added while another exists starts kept to the people chosen, and one that isn't
 * kept to them is shared with every Kvell admin, when restored from the recycle bin too. DATA-41: one with teachers, rooms or time-off requests can't be deleted.
 */
trigger KvellCenter on Kvell_Center__c (before insert, after insert, after update, before delete, after undelete) {
    if (Trigger.isDelete) KvellLocations.keep(Trigger.old);
    else if (Trigger.isBefore) KvellLocations.begin(Trigger.new);
    else KvellAccess.share(Trigger.new);
}
