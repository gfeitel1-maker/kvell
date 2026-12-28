/**
 * The access question (docs/engineering/access-question.md): who may do what once a center has several
 * departments. may(center, user, action, day) answers 'no', 'yes', or 'alone' (a yes kept in the access
 * record as "one super admin"). Rust (core/engine/access) and JavaScript (core/door/mayAccess.ts) answer it
 * too, all three held to core/door/cases/staticresources/KvellAccessCases.json.
 *
 * Asked for a center moved over alone, and none is yet: until then who opens a location is decided by KvellAccess
 * (ACCESS-42 to ACCESS-47). opens and whoOpens answer `open`, and asksFor `ask`, for many parts or people at once, always as may would.
 * It reads only the records it is given, never Salesforce's, and changes none. Ids and names are compared
 * with equals, or as the keys of a Set or Map, since == on text ignores capitals in Apex.
 */
public with sharing class KvellMay {
    private static final String NO = 'no';
    private static final String YES = 'yes';
    private static final String ALONE = 'alone';
    private static final Set<Integer> THIRTY_DAYS = new Set<Integer>{ 4, 6, 9, 11 };

    /** The day asked about, as dayNumber writes it; null when it isn't a real date. */
    private final Integer today;
    /** Every entry in `users`, those who don't count included. */
    private final List<Map<String, Object>> everyEntry;
    /** The users who count, by id. */
    private final Map<String, Map<String, Object>> users;
    /** The parts that are in `parts` exactly once, by id. */
    private final Map<String, Map<String, Object>> parts;
    /** The positions that count: an id no other entry holds. */
    private final List<Map<String, Object>> positions;
    private final List<Map<String, Object>> letIns;
    /** Who is asking: their id, their own entry (null when they don't count), and whether they are a super admin. */
    private final String asker;
    private final Map<String, Object> me;
    private final Boolean superAdmin;
    /** By part, the users who count and that day hold a position that counts, or are let in, at that very part; null until openersOf needs it. */
    private Map<String, Set<String>> standing;

    /** The answer, 'no', 'yes' or 'alone'. It never throws: anything it can't read is a no. */
    public static String may(Map<String, Object> center, String user, Map<String, Object> action, String day) {
        try {
            return new KvellMay(center, user, day).answerTo(action);
        } catch (Exception e) {
            // Each value is checked before it is used, so nothing is known to come here. If something does, it is a no.
            return NO;
        }
    }

    /** The same answer, for a caller with many to ask of records nobody changes meanwhile (KvellMayChange): the lists were read once, as this was made. */
    public String answerTo(Map<String, Object> action) {
        try {
            return answer(action);
        } catch (Exception e) {
            return NO; // as in may: nothing is known to come here
        }
    }

    /** The parts this person may `open` that day, each once: those may answers yes for, with the lists read once. It never throws: what it can't read opens nothing. */
    public static Set<String> opens(Map<String, Object> center, String user, String day) {
        try {
            KvellMay asked = new KvellMay(center, user, day);
            Set<String> found = new Set<String>();
            if (asked.me == null) return found;
            for (String part : asked.parts.keySet()) {
                if (asked.openersOf(part).contains(user)) found.add(part);
            }
            return found;
        } catch (Exception e) {
            return new Set<String>(); // as in may: nothing is known to come here
        }
    }

    /** Who may `open` each of these parts that day: every one asked about is a key, with nobody for one nobody opens. The same people may answers yes for, and it never throws either. */
    public static Map<String, Set<String>> whoOpens(Map<String, Object> center, Set<String> parts, String day) {
        Map<String, Set<String>> found = new Map<String, Set<String>>();
        if (parts == null) return found;
        try {
            KvellMay asked = new KvellMay(center, null, day);
            for (String part : parts) found.put(part, asked.openersOf(part));
        } catch (Exception e) {
            for (String part : parts) found.put(part, new Set<String>()); // nobody, for all of them alike
        }
        return found;
    }

    /** The parts this person may `ask` for that day, each once, as opens gives those they may open. */
    public static Set<String> asksFor(Map<String, Object> center, String user, String day) {
        Set<String> found = new Set<String>();
        try {
            KvellMay asked = new KvellMay(center, user, day);
            if (asked.today == null || asked.me == null) return found;
            for (String part : asked.parts.keySet()) {
                if (asked.asks(user, part)) found.add(part);
            }
            return found;
        } catch (Exception e) {
            return new Set<String>(); // as in may: nothing is known to come here
        }
    }

    /** For answerTo; anyone with one question asks may. */
    public KvellMay(Map<String, Object> center, String user, String day) {
        Map<String, Object> given = center == null ? new Map<String, Object>() : center;
        today = dayNumber(day);
        everyEntry = records(given.get('users'));
        users = counting(everyEntry);
        parts = heldOnce(records(given.get('parts')));
        positions = heldOnce(records(given.get('positions'))).values();
        letIns = records(given.get('letIns'));
        asker = user;
        me = users.get(user);
        superAdmin = isSuper(me);
    }

    private String answer(Map<String, Object> action) {
        if (today == null || me == null || action == null) return NO;
        String asked = idOf(action.get('do'));
        if (asked == null) return NO;
        String part = idOf(action.get('part'));
        if (asked.equals('open')) return yesWhen(opensPart(part));
        if (asked.equals('name')) return yesWhen(opensPart(part) || (superAdmin && parts.containsKey(part)));
        if (asked.equals('ask')) return yesWhen(asks(asker, part));
        if (asked.equals('decide') || asked.equals('decideSuper')) {
            String askedBy = idOf(action.get('askedBy'));
            // The asking itself, answered for the asker as things are now.
            Boolean mayStillAsk = asked.equals('decide') ? asks(askedBy, part) : isSuper(users.get(askedBy));
            return mayStillAsk ? decides(askedBy, idOf(action.get('forPerson'))) : NO;
        }
        if (asked.equals('askSuper') || asked.equals('runAccess') || asked.equals('erase')) return yesWhen(superAdmin);
        if (asked.equals('remove')) return yesWhen(superAdmin && isSuperBesides(users.get(idOf(action.get('user')))));
        if (asked.equals('stepDown')) return yesWhen(superAdmin && isSuperBesides(me));
        return NO;
    }

    private static String yesWhen(Boolean allowed) {
        return allowed ? YES : NO;
    }

    // ---------- the actions ----------

    /** In charge of the part, or let in, that day, to a part on its chain. */
    private Boolean opensPart(String part) {
        Set<String> chain = chainOf(parts, part);
        if (chain == null) return false;
        if (inCharge(chain).contains(asker)) return true;
        for (Map<String, Object> letIn : letIns) {
            if (asker.equals(idOf(letIn.get('User'))) && chain.contains(idOf(letIn.get('Part'))) && runs(letIn)) return true;
        }
        return false;
    }

    /** Everyone opensPart is true for: whoever stands on any part of its chain. */
    private Set<String> openersOf(String part) {
        Set<String> found = new Set<String>();
        Set<String> chain = today == null ? null : chainOf(parts, part);
        if (chain == null) return found;
        if (standing == null) stand();
        for (String above : chain) {
            if (standing.containsKey(above)) found.addAll(standing.get(above));
        }
        return found;
    }

    /** Reads every position and let-in once, into `standing`. */
    private void stand() {
        standing = new Map<String, Set<String>>();
        for (Map<String, Object> position : positions) {
            for (Map<String, Object> holder : records(position.get('Holders'))) stand(idOf(position.get('Part')), holder);
        }
        for (Map<String, Object> letIn : letIns) stand(idOf(letIn.get('Part')), letIn);
    }

    private void stand(String part, Map<String, Object> entry) {
        String who = idOf(entry.get('User'));
        if (part == null || !users.containsKey(who) || !runs(entry)) return;
        if (!standing.containsKey(part)) standing.put(part, new Set<String>());
        standing.get(part).add(who);
    }

    /** In charge of the part; or a super admin, when nobody is in charge of it or nobody else is a super admin. */
    private Boolean asks(String who, String part) {
        Set<String> chain = chainOf(parts, part);
        if (chain == null) return false;
        Set<String> holders = inCharge(chain);
        if (holders.contains(who)) return true;
        Map<String, Object> entry = users.get(who);
        return isSuper(entry) && (holders.isEmpty() || isOnlySuper(entry));
    }

    /** On a request its asker, who counts, may still make: for others; for themselves, only when there is no one else to, and then 'alone'. */
    private String decides(String askedBy, String forPerson) {
        if (!superAdmin || forPerson == null) return NO;
        String mine = idOf(me.get('Person'));
        if (!mine.equals(idOf(users.get(askedBy).get('Person'))) && !mine.equals(forPerson)) return YES;
        return isOnlySuper(me) ? ALONE : NO;
    }

    // ---------- people (the public ones are read by KvellMayChange too, so both read the records one way) ----------

    /** The users who count, by id: an id no other entry holds, a person, and not removed. */
    public static Map<String, Map<String, Object>> counting(List<Map<String, Object>> entries) {
        Map<String, Map<String, Object>> held = heldOnce(entries);
        Map<String, Map<String, Object>> found = new Map<String, Map<String, Object>>();
        for (String key : held.keySet()) {
            Map<String, Object> entry = held.get(key);
            if (idOf(entry.get('Person')) != null && !isRemoved(entry)) found.put(key, entry);
        }
        return found;
    }

    /** Only false, null or missing is not removed. */
    private static Boolean isRemoved(Map<String, Object> entry) {
        Object removed = entry.get('Removed');
        return removed != null && !(removed instanceof Boolean && !((Boolean) removed));
    }

    /** `Super` is exactly true. */
    public static Boolean isSuper(Map<String, Object> entry) {
        if (entry == null) return false;
        Object marked = entry.get('Super');
        return marked instanceof Boolean && (Boolean) marked;
    }

    /**
     * No other person might be a super admin, for one who is: counted over every entry, those who don't count
     * included, and one whose person can't be read is someone else. So doubt never lets anyone decide alone.
     */
    private Boolean isOnlySuper(Map<String, Object> whose) {
        String person = idOf(whose.get('Person'));
        for (Map<String, Object> entry : everyEntry) {
            if (mightBeSuper(entry) && !person.equals(idOf(entry.get('Person')))) return false;
        }
        return true;
    }

    /** `Removed` isn't exactly true, and `Super` is there and isn't false. */
    public static Boolean mightBeSuper(Map<String, Object> entry) {
        Object removed = entry.get('Removed');
        Object marked = entry.get('Super');
        if (removed instanceof Boolean && (Boolean) removed) return false;
        return marked != null && !(marked instanceof Boolean && !((Boolean) marked));
    }

    /** This user counts, and someone else, by person, is a super admin who counts. */
    private Boolean isSuperBesides(Map<String, Object> whose) {
        if (whose == null) return false;
        String person = idOf(whose.get('Person'));
        for (Map<String, Object> other : users.values()) {
            if (isSuper(other) && !person.equals(idOf(other.get('Person')))) return true;
        }
        return false;
    }

    // ---------- parts ----------

    /** The part and all it is under, `parts` being those there exactly once, by id; null when the chain is broken or the part isn't there. */
    public static Set<String> chainOf(Map<String, Map<String, Object>> parts, String part) {
        Set<String> chain = new Set<String>();
        String key = part;
        while (key != null) {
            Map<String, Object> here = parts.get(key);
            // Not in `parts` exactly once, or already on the chain.
            if (here == null || !chain.add(key)) return null;
            Object above = here.get('Under');
            if (above == null) return chain;
            key = idOf(above);
        }
        return null;
    }

    /** The users who count and hold, that day, a position that counts at a part on this chain. */
    private Set<String> inCharge(Set<String> chain) {
        Set<String> found = new Set<String>();
        for (Map<String, Object> position : positions) {
            if (!chain.contains(idOf(position.get('Part')))) continue;
            for (Map<String, Object> holder : records(position.get('Holders'))) {
                String who = idOf(holder.get('User'));
                if (users.containsKey(who) && runs(holder)) found.add(who);
            }
        }
        return found;
    }

    // ---------- reading the records ----------

    /** The records in a list: none when it is missing or isn't a list, and an entry that isn't a record is skipped. */
    public static List<Map<String, Object>> records(Object value) {
        List<Map<String, Object>> found = new List<Map<String, Object>>();
        if (!(value instanceof List<Object>)) return found;
        for (Object entry : (List<Object>) value) {
            if (entry instanceof Map<String, Object>) found.add((Map<String, Object>) entry);
        }
        return found;
    }

    /** The entries by `Id`, without those whose `Id` isn't an id or is held by another entry too. */
    public static Map<String, Map<String, Object>> heldOnce(List<Map<String, Object>> entries) {
        Map<String, Map<String, Object>> found = new Map<String, Map<String, Object>>();
        Set<String> seen = new Set<String>();
        for (Map<String, Object> entry : entries) {
            String key = idOf(entry.get('Id'));
            if (key == null) continue;
            if (seen.add(key)) found.put(key, entry);
            else found.remove(key);
        }
        return found;
    }

    /** Text that isn't empty, exactly as it is; null for anything else. */
    public static String idOf(Object value) {
        if (!(value instanceof String)) return null;
        String text = (String) value;
        return text.length() == 0 ? null : text;
    }

    /** A holder or a let-in runs that day: `From` to `To`, both included, or with no last day. */
    private Boolean runs(Map<String, Object> entry) {
        Integer starts = dayNumber(entry.get('From'));
        if (starts == null || starts > today) return false;
        Object last = entry.get('To');
        if (last == null) return true;
        Integer ends = dayNumber(last);
        return ends != null && today <= ends;
    }

    /** A real date written "YYYY-MM-DD" as the number YYYYMMDD, which sorts as days do; null for anything else. */
    public static Integer dayNumber(Object value) {
        if (!(value instanceof String)) return null;
        String text = (String) value;
        if (text.length() != 10 || !Pattern.matches('[0-9]{4}-[0-9]{2}-[0-9]{2}', text)) return null;
        // Checked here, not by Date.valueOf, which may take a day its month doesn't have.
        Integer y = Integer.valueOf(text.substring(0, 4));
        Integer m = Integer.valueOf(text.substring(5, 7));
        Integer d = Integer.valueOf(text.substring(8, 10));
        if (m < 1 || m > 12) return null;
        Boolean leap = Math.mod(y, 4) == 0 && (Math.mod(y, 100) != 0 || Math.mod(y, 400) == 0);
        Integer longest = 31;
        if (m == 2) longest = leap ? 29 : 28;
        else if (THIRTY_DAYS.contains(m)) longest = 30;
        return d < 1 || d > longest ? null : y * 10000 + m * 100 + d;
    }
}
