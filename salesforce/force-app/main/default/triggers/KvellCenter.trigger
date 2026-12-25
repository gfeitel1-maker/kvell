/**
 * ACCESS-44: a location added while another exists starts kept to the people chosen, and one that isn't
 * kept to them is shared with every Kvell admin, when restored from the recycle bin too. DATA-41: one with teachers, rooms or time-off requests can't be deleted.
 * KIND-8, KIND-9: a location's department sheet is one Kvell knows, and stays once it has rooms or teachers (KvellSheets).
 * In a center moved over to People and access (none is yet) KvellAccessDepartments decides instead; in any other, before an update nothing is done.
 */
trigger KvellCenter on Kvell_Center__c (before insert, before update, after insert, after update, before delete, after undelete) {
    if (Trigger.isBefore && !Trigger.isDelete) KvellSheets.check(Trigger.new, Trigger.oldMap);
    if (KvellAccessStore.movedOver()) KvellAccessDepartments.saving(Trigger.operationType, Trigger.isDelete ? Trigger.old : Trigger.new, Trigger.oldMap);
    else if (Trigger.isDelete) KvellLocations.keep(Trigger.old);
    else if (Trigger.isAfter) KvellAccess.share(Trigger.new);
    else if (Trigger.isInsert) KvellLocations.begin(Trigger.new);
}
