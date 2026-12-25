/**
 * Which jobs are one person's (docs/engineering/access-one-person.md) is changed by KvellPersonJobs alone, and one taken apart is
 * restored by nobody: a record brought back from the recycle bin would join two people again with nobody asked.
 */
trigger KvellPersonJobRecords on Kvell_Person_Job__c (before insert, before update, before delete, after undelete) {
    KvellPersonJobs.guard(Trigger.isDelete ? Trigger.old : Trigger.new, !Trigger.isUndelete);
}
