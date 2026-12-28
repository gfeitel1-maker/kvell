/**
 * How far a center's move to People and access is (docs/engineering/access-move.md) is kept by KvellMove alone, the copy of
 * the access records beside it by KvellAccessStore, and never
 * deleted or restored: the draft in it is thrown away by writing over it.
 */
trigger KvellMoveRecord on Kvell_Move__c (before insert, before update, before delete, after undelete) {
    KvellMove.guard(Trigger.isDelete ? Trigger.old : Trigger.new, Trigger.isInsert || Trigger.isUpdate);
}
