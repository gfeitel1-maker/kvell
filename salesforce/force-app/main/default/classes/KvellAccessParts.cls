/**
 * What a location added or removed by Kvell's door does to the access records of a center moved over to People and access
 * (docs/engineering/access-salesforce.md, "What must ask, once moved over"): its part comes and goes with it, each with its one
 * entry in the access record, answering as the in-memory door does (core/door/memoryDoor.js, partAdded and partRemoved).
 *
 * For KvellDoor alone, inside its savepoint, once it has checked who asks: it decides nothing about who may, and every refusal
 * is the door's own, so all of it is put back. In a center not moved over, which every center is yet, nothing here does anything.
 */
public with sharing class KvellAccessParts {
    @TestVisible
    private static final String BUSY = 'Someone is changing access right now. Please try again in a moment. Nothing was saved.';
    @TestVisible
    private static final String UNREADABLE = 'That didn\'t go through. Please reload the page and try again. Nothing was saved.';
    @TestVisible
    private static final String PART_UNDER = 'Another department is under this one. Move it first. Nothing was saved.';

    /**
     * Holds everyone else's change to access back until this save ends. The door calls it before it reads or locks anything
     * else, so two saves never wait on each other. Records that can't be read are no refusal yet: they open nothing, so the
     * door's own checks, next, say that.
     */
    public static void hold() {
        if (!KvellAccessStore.movedOver()) return;
        try {
            KvellAccessStore.lock();
        } catch (KvellAccessStore.BusyException e) {
            throw new KvellDoor.RefusalException(BUSY);
        } catch (KvellAccessStore.UnreadableException e) {
            return;
        }
    }

    /**
     * ACCESS-69: the location just added has a part of its own, with nothing above it, and whoever added it is let in from
     * today with no last day, and nobody else. Its share is saved here too, so whatever the person saves there next goes in.
     */
    public static void added(Id location) {
        if (!KvellAccessStore.movedOver()) return;
        Map<String, Object> center = locked();
        String part = (String) location;
        String today = KvellAccessNow.day(center);
        if (today == null) throw new KvellDoor.RefusalException(UNREADABLE);
        for (Map<String, Object> held : KvellMay.records(center.get('parts'))) {
            if (part.equals(KvellMay.idOf(held.get('Id')))) throw new KvellDoor.RefusalException(UNREADABLE);
        }
        String letIn = newId(center);
        KvellMayChange.addTo(center, 'parts', new Map<String, Object>{ 'Id' => part, 'Under' => null });
        KvellMayChange.addTo(center, 'letIns', new Map<String, Object>{ 'Id' => letIn, 'User' => UserInfo.getUserId(), 'Part' => part, 'From' => today, 'To' => null });
        Map<String, Object> entry = entryOf('addedPart', part);
        entry.put('LetIn', letIn);
        keep(center, entry);
        try {
            KvellAccessShares.match(new Set<Id>{ location }, new Set<Id>());
        } catch (KvellAccessStore.BusyException e) {
            throw new KvellDoor.RefusalException(BUSY);
        }
    }

    /**
     * ACCESS-48: refused while another part is under this location's, at every call a big location takes, the first one too.
     * When it is `going`, in the call that deletes it next, its part goes, with every position and let-in there and every request
     * about them, and the entry says what went and what the location was called.
     */
    public static void removed(Id location, String name, Boolean going) {
        if (!KvellAccessStore.movedOver()) return;
        Map<String, Object> center = locked();
        String part = (String) location;
        for (Map<String, Object> held : KvellMay.records(center.get('parts'))) {
            if (part.equals(KvellMay.idOf(held.get('Under')))) throw new KvellDoor.RefusalException(PART_UNDER);
        }
        if (!going) return;

        Set<String> itself = new Set<String>{ part };
        KvellMayChange.takeOut(center, 'parts', new Set<String>{ 'Id' }, itself, null);
        Set<String> itAndItsPositions = itself.clone();
        List<Object> positions = new List<Object>();
        List<Object> holders = new List<Object>();
        for (Map<String, Object> position : KvellMayChange.takeOut(center, 'positions', new Set<String>{ 'Part' }, itself, null)) {
            // One with no id is asked for by nothing.
            if (KvellMay.idOf(position.get('Id')) != null) itAndItsPositions.add(KvellMay.idOf(position.get('Id')));
            positions.add(ofPosition(position, KvellMayChange.asItWas(position, new List<String>{ 'Title' })));
            for (Map<String, Object> holder : KvellMay.records(position.get('Holders'))) {
                holders.add(ofPosition(position, KvellMayChange.asItWas(holder, new List<String>{ 'User', 'From', 'To' })));
            }
        }
        List<Object> letIns = new List<Object>();
        for (Map<String, Object> letIn : KvellMayChange.takeOut(center, 'letIns', new Set<String>{ 'Part' }, itself, null)) letIns.add(KvellMayChange.letInAsItWas(letIn));
        // Looked for once, so the entry has them in the order they were asked.
        List<Object> requests = new List<Object>();
        for (Map<String, Object> request : KvellMayChange.takeOut(center, 'requests', new Set<String>{ 'Part', 'Under', 'Position' }, itAndItsPositions, null)) {
            requests.add(KvellMayChange.asKept(request));
        }

        Map<String, Object> entry = entryOf('removedPart', part);
        entry.put('Name', name);
        if (!positions.isEmpty()) entry.put('Positions', positions);
        if (!holders.isEmpty()) entry.put('Holders', holders);
        if (!letIns.isEmpty()) entry.put('LetIns', letIns);
        if (!requests.isEmpty()) entry.put('Requests', requests);
        keep(center, entry);
    }

    /** The access records, locked just before they are changed; refused when any list in them is something else. */
    private static Map<String, Object> locked() {
        Map<String, Object> center;
        try {
            center = KvellAccessStore.lock();
        } catch (KvellAccessStore.BusyException e) {
            throw new KvellDoor.RefusalException(BUSY);
        } catch (KvellAccessStore.UnreadableException e) {
            throw new KvellDoor.RefusalException(UNREADABLE);
        }
        for (String name : KvellMayChange.LISTS_WITH_IDS) {
            if (!KvellMayChange.isListOrNothing(center.get(name))) throw new KvellDoor.RefusalException(UNREADABLE);
        }
        return center;
    }

    private static void keep(Map<String, Object> center, Map<String, Object> entry) {
        center.put('record', new List<Object>{ entry });
        try {
            KvellAccessStore.save(center);
        } catch (KvellAccessStore.UnreadableException e) {
            throw new KvellDoor.RefusalException(UNREADABLE); // too long to be kept whole
        }
    }

    private static Map<String, Object> entryOf(String what, String part) {
        return new Map<String, Object>{
            'At' => KvellAccessNow.moment().formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''), 'By' => UserInfo.getUserId(), 'What' => what, 'Part' => part
        };
    }

    /** These fields with the position they are of, when it has an id. */
    private static Map<String, Object> ofPosition(Map<String, Object> position, Map<String, Object> fields) {
        if (position.containsKey('Id')) fields.put('Position', position.get('Id'));
        return fields;
    }

    /** 32 random hex characters that no access record has as its id or its person. */
    private static String newId(Map<String, Object> center) {
        Set<String> taken = new Set<String>();
        for (String name : KvellMayChange.LISTS_WITH_IDS) {
            for (Map<String, Object> one : KvellMay.records(center.get(name))) {
                taken.add(KvellMay.idOf(one.get('Id')));
                taken.add(KvellMay.idOf(one.get('Person')));
            }
        }
        String id;
        do {
            id = EncodingUtil.convertToHex(Crypto.generateAesKey(128));
        } while (taken.contains(id));
        return id;
    }
}
