/**
 * What the KvellCenter trigger does in a center moved over to People and access (docs/engineering/access-salesforce.md, "Who
 * owns a department"): every location is a department the empty queue owns, kept to the people chosen, and is added and
 * removed by Kvell's door alone, so access comes and goes with it. No center is moved over yet; in any other the trigger never
 * comes here.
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

    /**
     * For the trigger alone, whoever saves, a system administrator too. It holds to this:
     * - before a location is added, or changed, its owner is the queue and it is kept to the people chosen, whatever was sent;
     *   where the queue isn't there, one isn't added, and one changed keeps the owner it had;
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
        Id queue = queueId();
        for (Kvell_Center__c c : locations) keep(c, queue == null ? before.get(c.Id).OwnerId : queue);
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
        if (!theirs.isEmpty()) Database.update(theirs, false, AccessLevel.SYSTEM_MODE);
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

    /** The queue, when it is there and may own a location; null otherwise. */
    private static Id queueId() {
        for (QueueSobject q : [SELECT QueueId FROM QueueSobject WHERE SobjectType = 'Kvell_Center__c' AND Queue.DeveloperName = :queueName WITH SYSTEM_MODE LIMIT 1]) return q.QueueId;
        return null;
    }
}
