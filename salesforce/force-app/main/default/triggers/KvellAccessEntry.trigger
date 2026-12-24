/**
 * The access record of a center moved over (docs/engineering/access-salesforce.md) is only ever added to, by
 * KvellAccessStore alone. An entry is never changed, deleted or restored.
 */
trigger KvellAccessEntry on Kvell_Access_Entry__c (before insert, before update, before delete, after undelete) {
    KvellAccessStore.guard(Trigger.isDelete ? Trigger.old : Trigger.new, Trigger.isInsert);
}
