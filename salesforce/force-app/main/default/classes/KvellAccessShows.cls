/**
 * What a waiting request shows whoever decides on it (docs/engineering/access-door.md, "What a request shows"), answering as the
 * in-memory door does (core/door/memoryDoor.js, shownOf): which parts an approval would open, to whom, and who they are here.
 * It is worked out from the access records as they are stored, never as handed over, so someone turned off is still shown, and
 * what was shown can be compared with what is so now. It reads nothing in Salesforce and changes nothing.
 */
public with sharing class KvellAccessShows {
    private final List<Map<String, Object>> partsInOrder;
    private final Map<String, Map<String, Object>> parts;
    /** The chain of each part in `parts` exactly once whose chain isn't broken. */
    private final Map<String, Set<String>> chains = new Map<String, Set<String>>();
    private final List<Map<String, Object>> usersInOrder;
    private final Map<String, Map<String, Object>> everyone;
    private final Map<String, Map<String, Object>> counting;
    private final Set<String> listed = new Set<String>();
    /** How many entries `users` holds, whatever they are. */
    private final Integer users;
    private final List<Map<String, Object>> positionsInOrder;
    private final Map<String, Map<String, Object>> positions;
    private final List<Map<String, Object>> letIns;
    private final Integer today;
    /** By part, everyone with a holder entry or a let-in at that very part whose time hasn't ended; null until a move is shown. */
    private Map<String, Set<String>> lasting;

    public KvellAccessShows(Map<String, Object> center, String day) {
        partsInOrder = KvellMay.records(center.get('parts'));
        parts = KvellMay.heldOnce(partsInOrder);
        for (String part : parts.keySet()) {
            Set<String> chain = KvellMay.chainOf(parts, part);
            if (chain != null) chains.put(part, chain);
        }
        usersInOrder = KvellMay.records(center.get('users'));
        everyone = KvellMay.heldOnce(usersInOrder);
        counting = KvellMay.counting(usersInOrder);
        for (Map<String, Object> user : usersInOrder) listed.add(KvellMay.idOf(user.get('Id')));
        users = center.get('users') instanceof List<Object> ? ((List<Object>) center.get('users')).size() : 0;
        positionsInOrder = KvellMay.records(center.get('positions'));
        positions = KvellMay.heldOnce(positionsInOrder);
        letIns = KvellMay.records(center.get('letIns'));
        today = KvellMay.dayNumber(day);
    }

    /** The part a request to hold, let in or move is for: for hold, its position's; null for one that names none. */
    public Object partOf(Map<String, Object> request) {
        if (!'hold'.equals(KvellMay.idOf(request.get('Want')))) return request.get('Part');
        Map<String, Object> position = positions.get(KvellMay.idOf(request.get('Position')));
        return position == null ? null : position.get('Part');
    }

    /** The sign-ins whose removal a request may have to tell of, to be looked for in the access record (KvellAccessStore.removalsOf); none for most. */
    public Set<String> signInsRemoved(Map<String, Object> request) {
        Set<String> found = new Set<String>();
        String want = KvellMay.idOf(request.get('Want'));
        String who = whoIs(request);
        if ('place'.equals(want) || (who != 'removed' && who != 'sameAs')) return found;
        String person = personRemoved(KvellMay.idOf(request.get(who == 'removed' ? 'User' : 'SameAs')));
        if (person == null) return found;
        for (Map<String, Object> user : usersInOrder) {
            if (person.equals(KvellMay.idOf(user.get('Person'))) && KvellMay.idOf(user.get('Id')) != null) found.add(KvellMay.idOf(user.get('Id')));
        }
        return found;
    }

    /** What this request shows; `removals` are the entries that removed anyone it tells of, in the access record's order, and may be others' too. */
    public Map<String, Object> of(Map<String, Object> request, List<Map<String, Object>> removals) {
        String want = KvellMay.idOf(request.get('Want'));
        List<Object> opens = new List<Object>();
        if (!'super'.equals(want)) {
            String part = KvellMay.idOf(partOf(request));
            for (Map<String, Object> one : partsInOrder) {
                Set<String> chain = chains.get(KvellMay.idOf(one.get('Id')));
                if (part != null && chain != null && chain.contains(part)) opens.add(one.get('Id'));
            }
        }
        Map<String, Object> shown = new Map<String, Object>{
            'opens' => opens, 'to' => new List<Object>(), 'who' => null, 'person' => request.get('SameAs'), 'removedAt' => null, 'users' => null
        };
        if ('place'.equals(want)) {
            shown.put('to', gaining(request));
            return shown;
        }
        if (request.get('User') != null) shown.put('to', new List<Object>{ request.get('User') });
        String who = whoIs(request);
        shown.put('who', who);
        Set<String> signIns = signInsRemoved(request);
        for (Map<String, Object> entry : removals) {
            if (signIns.contains(KvellMay.idOf(entry.get('User')))) shown.put('removedAt', entry.get('At')); // the last one stays
        }
        if (who == 'new') shown.put('users', users);
        return shown;
    }

    /** Who a request is for: 'user', 'removed', 'sameAs' or 'new'; null for anyone else. */
    private String whoIs(Map<String, Object> request) {
        String user = KvellMay.idOf(request.get('User'));
        if (user == null) return null;
        if (counting.containsKey(user)) return 'user';
        if (personRemoved(user) != null) return 'removed';
        if (listed.contains(user)) return null;
        return request.get('SameAs') == null ? 'new' : 'sameAs';
    }

    /** The person of someone removed, whose sign-in is there exactly once; null for anyone else. */
    private String personRemoved(String user) {
        Map<String, Object> held = everyone.get(user);
        if (held == null) return null;
        Object removed = held.get('Removed');
        return removed instanceof Boolean && (Boolean) removed ? KvellMay.idOf(held.get('Person')) : null;
    }

    /** Every user who counts, in `users`' order, whom moving a part under another would open it to, now or later. */
    private List<Object> gaining(Map<String, Object> request) {
        List<Object> found = new List<Object>();
        Set<String> above = chains.get(KvellMay.idOf(request.get('Under')));
        if (above == null) return found;
        Set<String> gained = above.clone();
        Set<String> own = chains.get(KvellMay.idOf(request.get('Part')));
        if (own != null) gained.removeAll(own);
        Set<String> there = new Set<String>();
        if (lasting == null) readLasting();
        for (String part : gained) if (lasting.containsKey(part)) there.addAll(lasting.get(part));
        for (Map<String, Object> user : usersInOrder) {
            String id = KvellMay.idOf(user.get('Id'));
            if (there.contains(id) && counting.containsKey(id)) found.add(id);
        }
        return found;
    }

    /** Reads every position and let-in once, into `lasting`. */
    private void readLasting() {
        lasting = new Map<String, Set<String>>();
        for (Map<String, Object> position : positionsInOrder) {
            for (Map<String, Object> holder : KvellMay.records(position.get('Holders'))) keepLasting(KvellMay.idOf(position.get('Part')), holder);
        }
        for (Map<String, Object> letIn : letIns) keepLasting(KvellMay.idOf(letIn.get('Part')), letIn);
    }

    private void keepLasting(String part, Map<String, Object> held) {
        if (part == null || !hasNotEnded(held)) return;
        if (!lasting.containsKey(part)) lasting.put(part, new Set<String>());
        lasting.get(part).add(KvellMay.idOf(held.get('User')));
    }

    /** A holder or a let-in with no last day, or one that isn't past, whatever its first. */
    private Boolean hasNotEnded(Map<String, Object> held) {
        if (held.get('To') == null) return true;
        Integer last = KvellMay.dayNumber(held.get('To'));
        return last != null && today != null && last >= today;
    }
}
