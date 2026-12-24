/**
 * What the KvellCenter trigger does in a center moved over to People and access (docs/engineering/access-salesforce.md, "Who
 * owns a department"): every location is a department the empty queue owns, kept to the people chosen, and is added and
 * removed by Kvell's door alone, so access comes and goes with it. One the center had before it was moved over keeps its owner
 * and its box until the move's tidying gives it to the queue (docs/engineering/access-move.md, "The switch"). No center is moved
 * over yet; in any other the trigger never comes here.
 */
public without sharing class KvellAccessDepartments {
    @TestVisible
    private static final String ADD_IN_KVELL = 'Locations are added in Kvell, in Setup. Nothing was saved.';
    @TestVisible
    private static final String REMOVE_IN_KVELL = 'Locations are removed in Kvell, in Setup. Nothing was saved.';
    @TestVisible
    private static final String NOT_SET_UP = 'Kvell isn\'t set up fully in Salesforce. Please ask whoever manages it. Nothing was saved.';
    /** The queue with nobody in it (queues/); a test gives another name to be without one. */
    @TestVisible
    private static String queueName = 'Kvell_Departments';
    /** True only while this class gives locations to the queue, so the trigger does that to them. */
    private static Boolean giving = false;

    /**
     * For the trigger alone, whoever saves, a system administrator too. It holds to this:
     * - before a location is added its owner is the queue and it is kept to the people chosen, whatever was sent; where the queue
     *   isn't there, one isn't added;
     * - one changed keeps the owner and the box it had, whatever was sent, since its owner may have no share of their own yet.
     *   Only giveToQueue and takeFrom hand one to the queue, and then it is kept to the people chosen too;
     * - one is added only by Kvell's door, one at a time, and never restored: it would have no part, and open to nobody;
     * - one is deleted only by Kvell's door, or when the access records can be read and no part is its own, so a stray can be
     *   cleared; and either way only when it is empty (DATA-41).
     * It writes no share: KvellAccessShares does.
     */
    public static void saving(TriggerOperation moment, List<Kvell_Center__c> locations, Map<Id, Kvell_Center__c> before) {
        if (moment == TriggerOperation.BEFORE_INSERT) adding(locations);
        else if (moment == TriggerOperation.BEFORE_UPDATE) changing(locations, before);
        else if (moment == TriggerOperation.BEFORE_DELETE) removing(locations);
        else if (moment == TriggerOperation.AFTER_UNDELETE) refuse(locations, ADD_IN_KVELL);
    }

    private static void adding(List<Kvell_Center__c> locations) {
        if (!KvellDoor.isAdding() || locations.size() != 1) {
            refuse(locations, ADD_IN_KVELL);
            return;
        }
        Id queue = queueId();
        if (queue == null) {
            refuse(locations, NOT_SET_UP);
            return;
        }
        for (Kvell_Center__c c : locations) keep(c, queue);
    }

    private static void changing(List<Kvell_Center__c> locations, Map<Id, Kvell_Center__c> before) {
        Id queue = giving ? queueId() : null;
        for (Kvell_Center__c c : locations) {
            if (queue != null) {
                keep(c, queue);
                continue;
            }
            c.OwnerId = before.get(c.Id).OwnerId;
            c.Only_People_Chosen__c = before.get(c.Id).Only_People_Chosen__c;
        }
    }

    private static void keep(Kvell_Center__c c, Id owner) {
        c.OwnerId = owner;
        c.Only_People_Chosen__c = true;
    }

    private static void removing(List<Kvell_Center__c> locations) {
        List<Kvell_Center__c> allowed = new List<Kvell_Center__c>();
        List<Kvell_Center__c> others = new List<Kvell_Center__c>();
        for (Kvell_Center__c c : locations) {
            if (KvellDoor.isRemoving(c.Id)) allowed.add(c);
            else others.add(c);
        }
        if (!others.isEmpty()) {
            Set<String> parts = partsHeld();
            for (Kvell_Center__c c : others) {
                if (parts == null || parts.contains((String) c.Id)) c.addError(REMOVE_IN_KVELL);
                else allowed.add(c);
            }
        }
        if (!allowed.isEmpty()) KvellLocations.keep(allowed);
    }

    /**
     * Gives the queue every department these people still own, each on its own, so one Salesforce refuses holds back nothing else;
     * the trigger does it, as at any save. Whoever asks has checked who may: only KvellPeople does, for someone removed.
     */
    public static void takeFrom(Set<Id> people) {
        if (!KvellAccessStore.movedOver()) return;
        List<Kvell_Center__c> theirs = [SELECT Id FROM Kvell_Center__c WHERE OwnerId IN :people WITH SYSTEM_MODE];
        give(theirs);
    }

    /** For the move's tidying alone (KvellMoveTidy): gives the queue this department, and keeps it to the people chosen. Whether it is the queue's now. */
    public static Boolean giveToQueue(Id department) {
        return KvellAccessStore.movedOver() && queueId() != null && give(new List<Kvell_Center__c>{ new Kvell_Center__c(Id = department) });
    }

    /** Whether every one was saved. */
    private static Boolean give(List<Kvell_Center__c> locations) {
        Boolean allSaved = true;
        giving = true;
        try {
            for (Database.SaveResult result : Database.update(locations, false, AccessLevel.SYSTEM_MODE)) allSaved = allSaved && result.isSuccess();
        } finally {
            giving = false;
        }
        return allSaved;
    }

    /** The departments the queue doesn't own yet, or that aren't kept to the people chosen, by name; every one when there is no queue. */
    public static List<Id> notGiven() {
        Id queue = queueId();
        List<Id> found = new List<Id>();
        for (Kvell_Center__c c : [SELECT Id, OwnerId, Only_People_Chosen__c FROM Kvell_Center__c WITH SYSTEM_MODE ORDER BY Name, Id]) {
            if (queue == null || c.OwnerId != queue || !c.Only_People_Chosen__c) found.add(c.Id);
        }
        return found;
    }

    /** Those of these people who own a department. */
    public static Set<Id> owners(Set<Id> people) {
        Set<Id> found = new Set<Id>();
        for (Kvell_Center__c c : [SELECT OwnerId FROM Kvell_Center__c WHERE OwnerId IN :people WITH SYSTEM_MODE]) found.add(c.OwnerId);
        return found;
    }

    /** The id of every entry in `parts`; null when any of it can't be read, so nobody can say which location has none. */
    private static Set<String> partsHeld() {
        Map<String, Object> center = KvellAccessStore.read();
        Object parts = center == null ? null : center.get('parts');
        if (!(parts instanceof List<Object>)) return null;
        Set<String> found = new Set<String>();
        for (Object part : (List<Object>) parts) {
            String id = part instanceof Map<String, Object> ? KvellMay.idOf(((Map<String, Object>) part).get('Id')) : null;
            if (id == null) return null;
            found.add(id);
        }
        return found;
    }

    private static void refuse(List<Kvell_Center__c> locations, String why) {
        for (Kvell_Center__c c : locations) c.addError(why);
    }

    /** What that queue is called, for the step that makes it (KvellMoveStep). */
    public static String nameOfQueue() {
        return queueName;
    }

    /** The queue, when it is there and may own a location; null otherwise. */
    public static Id queueId() {
        for (QueueSobject q : [SELECT QueueId FROM QueueSobject WHERE SobjectType = 'Kvell_Center__c' AND Queue.DeveloperName = :queueName WITH SYSTEM_MODE LIMIT 1]) return q.QueueId;
        return null;
    }
}
