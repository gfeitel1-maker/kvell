/**
 * Why someone opens a location now and wasn't to when the center was moved over, or the other way round, for the check on the move's
 * page (docs/engineering/access-move.md, "movePage"): the newest entry of the access record since the move's own that says so.
 * For KvellMove alone, which has asked who asks. It reads the newest 1,500 entries at most; a change before those isn't found.
 */
public without sharing class KvellMoveSince {
    /** How many times it asks for 500 entries, 20 queries each. */
    @TestVisible
    private static Integer mostAsked = 3;

    private final Map<String, Object> center;
    private final Map<String, Map<String, Object>> parts;
    /** The part each position there is, or was, belongs to. */
    private final Map<String, String> partOf = new Map<String, String>();
    /** Newest first. */
    private final List<Map<String, Object>> entries = new List<Map<String, Object>>();

    public KvellMoveSince(Map<String, Object> center) {
        this.center = center;
        parts = KvellMay.heldOnce(KvellMay.records(center.get('parts')));
        for (Map<String, Object> position : KvellMay.records(center.get('positions'))) partOf.put(KvellMay.idOf(position.get('Id')), KvellMay.idOf(position.get('Part')));
        Integer place = null;
        for (Integer i = 0; i < mostAsked; i++) {
            Map<String, Object> some = KvellAccessStore.entriesBefore(place);
            List<Object> record = (List<Object>) some.get('record');
            for (Integer j = record.size() - 1; j >= 0; j--) {
                if (!(record[j] instanceof Map<String, Object>)) continue; // nothing in it can be known
                Map<String, Object> entry = (Map<String, Object>) record[j];
                String what = KvellMay.idOf(entry.get('What'));
                if ('moved'.equals(what)) return; // the move's own come first, so everything since is read
                if ('removedPart'.equals(what)) {
                    for (Map<String, Object> position : KvellMay.records(entry.get('Positions'))) partOf.put(KvellMay.idOf(position.get('Position')), KvellMay.idOf(entry.get('Part')));
                }
                if (!'named'.equals(what)) entries.add(entry);
            }
            place = (Integer) some.get('from');
            if (place == null || place == 0) return;
        }
    }

    /**
     * { At, By, What } of the newest that gave or took this person something for this location or a part above it, by any sign-in of
     * theirs, removed them, or everyone, added or removed the location, or moved a part it is under; null when none did.
     */
    public Map<String, Object> newestAbout(String user, String location) {
        Set<String> theirs = KvellAccessNow.signInsOf(center, user);
        theirs.add(user);
        Set<String> chain = KvellMay.chainOf(parts, location);
        if (chain == null) chain = new Set<String>();
        chain.add(location);
        for (Map<String, Object> entry : entries) {
            if (isAbout(entry, theirs, location, chain)) return new Map<String, Object>{ 'At' => entry.get('At'), 'By' => entry.get('By'), 'What' => entry.get('What') };
        }
        return null;
    }

    private Boolean isAbout(Map<String, Object> entry, Set<String> theirs, String location, Set<String> chain) {
        String what = KvellMay.idOf(entry.get('What'));
        // Everyone was put back as removed, from a copy that was behind.
        if ('putBack'.equals(what) && entry.get('Behind') == true) return true;
        // Asking, refusing and taking back a request, a new empty position, and a name taken out, give and take nothing.
        if (what == null || new Set<String>{ 'asked', 'refused', 'withdrew', 'addedPosition', 'erasedName' }.contains(what)) return false;
        if (what.equals('addedPart') || what.equals('removedPart')) return location.equals(KvellMay.idOf(entry.get('Part')));
        if (what.equals('approved') && 'place'.equals(KvellMay.idOf(entry.get('Want')))) return chain.contains(KvellMay.idOf(entry.get('Part')));
        if (what.equals('removed') && theirs.contains(KvellMay.idOf(entry.get('User')))) return true;
        if (theirs.contains(KvellMay.idOf(entry.get('User'))) && isIn(entry, chain)) return true;
        for (String went : new List<String>{ 'Holders', 'LetIns' }) {
            for (Map<String, Object> one : KvellMay.records(entry.get(went))) if (theirs.contains(KvellMay.idOf(one.get('User'))) && isIn(one, chain)) return true;
        }
        return false;
    }

    /** Whether what this names is a position, or a let-in, at one of these parts. */
    private Boolean isIn(Map<String, Object> one, Set<String> chain) {
        String position = KvellMay.idOf(one.get('Position'));
        return chain.contains(position != null ? partOf.get(position) : KvellMay.idOf(one.get('Part')));
    }
}
