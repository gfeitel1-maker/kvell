/**
 * The access records of a center moved over (docs/engineering/access-salesforce.md) are changed by KvellAccessStore
 * alone, which makes one only as KvellMove moves the center over or KvellWayBack puts a lost one back, and deleted or restored by nobody: a record here is what says a center is moved over.
 */
trigger KvellAccessRecords on Kvell_Access__c (before insert, before update, before delete, after undelete) {
    KvellAccessStore.guard(Trigger.isDelete ? Trigger.old : Trigger.new, Trigger.isUpdate || (Trigger.isInsert && KvellAccessStore.isBeginning()));
}
