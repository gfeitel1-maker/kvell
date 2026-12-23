/**
 * The access question (docs/engineering/access-question.md): who may do what once a center has several
 * departments. may(center, user, action, day) answers 'no', 'yes', or 'alone' (a yes kept in the access
 * record as "one super admin"). Rust (core/engine/access) and JavaScript (core/door/mayAccess.ts) answer it
 * too, all three held to core/door/cases/staticresources/KvellAccessCases.json.
 *
 * Nothing asks it yet: who opens a location is still decided by KvellAccess (ACCESS-42 to ACCESS-47).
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
    private final List<Map<String, Object>> positions;
    private final List<Map<String, Object>> letIns;
    /** Who is asking: their id, their own entry (null when they don't count), and whether they are a super admin. */
    private final String asker;
    private final Map<String, Object> me;
    private final Boolean superAdmin;

    /** The answer, 'no', 'yes' or 'alone'. It never throws: anything it can't read is a no. */
    public static String may(Map<String, Object> center, String user, Map<String, Object> action, String day) {
        try {
            return new KvellMay(center, user, day).answer(action);
        } catch (Exception e) {
            // Each value is checked before it is used, so nothing is known to come here. If something does, it is a no.
            return NO;
        }
    }

    private KvellMay(Map<String, Object> center, String user, String day) {
        Map<String, Object> given = center == null ? new Map<String, Object>() : center;
        today = dayNumber(day);
        everyEntry = records(given.get('users'));
        users = counting(everyEntry);
        parts = heldOnce(records(given.get('parts')));
        positions = records(given.get('positions'));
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
        String who = idOf(action.get('user'));
        if (asked.equals('open')) return yesWhen(opens(part));
        if (asked.equals('name')) return yesWhen(opens(part) || (superAdmin && parts.containsKey(part)));
        if (asked.equals('ask')) return yesWhen(asks(part));
        if (asked.equals('decide')) return decides(idOf(action.get('askedBy')), idOf(action.get('forPerson')));
        if (asked.equals('runAccess') || asked.equals('erase')) return yesWhen(superAdmin);
        if (asked.equals('remove')) return yesWhen(superAdmin && users.containsKey(who) && !isLastSuper(who));
        if (asked.equals('stepDown')) return yesWhen(superAdmin && isSuper(users.get(who)) && !isLastSuper(who));
        return NO;
    }

    private static String yesWhen(Boolean allowed) {
        return allowed ? YES : NO;
    }

    // ---------- the actions ----------

    /** In charge of the part, or let in, that day, to a part on its chain. */
    private Boolean opens(String part) {
        Set<String> chain = chainOf(part);
        if (chain == null) return false;
        if (inCharge(chain).contains(asker)) return true;
        for (Map<String, Object> letIn : letIns) {
            if (asker.equals(idOf(letIn.get('User'))) && chain.contains(idOf(letIn.get('Part'))) && runs(letIn)) return true;
        }
        return false;
    }

    /** In charge of the part; or a super admin, when nobody is in charge of it or nobody else is a super admin. */
    private Boolean asks(String part) {
        Set<String> chain = chainOf(part);
        if (chain == null) return false;
        Set<String> holders = inCharge(chain);
        return holders.contains(asker) || (superAdmin && (holders.isEmpty() || isOnlySuper()));
    }

    /** A super admin decides for others; for themselves, only when there is no one else to, and then 'alone'. */
    private String decides(String askedBy, String forPerson) {
        Map<String, Object> whoAsked = users.get(askedBy);
        if (!superAdmin || whoAsked == null || forPerson == null) return NO;
        String mine = idOf(me.get('Person'));
        if (!mine.equals(idOf(whoAsked.get('Person'))) && !mine.equals(forPerson)) return YES;
        return isOnlySuper() ? ALONE : NO;
    }

    // ---------- people ----------

    /** The users who count, by id: an id no other entry holds, a person, and not removed. */
    private static Map<String, Map<String, Object>> counting(List<Map<String, Object>> entries) {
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
    private static Boolean isSuper(Map<String, Object> entry) {
        if (entry == null) return false;
        Object marked = entry.get('Super');
        return marked instanceof Boolean && (Boolean) marked;
    }

    /**
     * No other person is a super admin, for one who is: counted over every entry that isn't removed, those who
     * don't count included, and one whose person can't be read is someone else.
     */
    private Boolean isOnlySuper() {
        String mine = idOf(me.get('Person'));
        for (Map<String, Object> entry : everyEntry) {
            if (isSuper(entry) && !isRemoved(entry) && !mine.equals(idOf(entry.get('Person')))) return false;
        }
        return true;
    }

    /** This user is a super admin and no other user is: counted by sign-in. */
    private Boolean isLastSuper(String who) {
        if (!isSuper(users.get(who))) return false;
        for (String other : users.keySet()) {
            if (!other.equals(who) && isSuper(users.get(other))) return false;
        }
        return true;
    }

    // ---------- parts ----------

    /** The part and all it is under; null when the chain is broken or the part isn't there. */
    private Set<String> chainOf(String part) {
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

    /** The users who count and hold, that day, a position at a part on this chain. */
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
    private static List<Map<String, Object>> records(Object value) {
        List<Map<String, Object>> found = new List<Map<String, Object>>();
        if (!(value instanceof List<Object>)) return found;
        for (Object entry : (List<Object>) value) {
            if (entry instanceof Map<String, Object>) found.add((Map<String, Object>) entry);
        }
        return found;
    }

    /** The entries by `Id`, without those whose `Id` isn't an id or is held by another entry too. */
    private static Map<String, Map<String, Object>> heldOnce(List<Map<String, Object>> entries) {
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
    private static String idOf(Object value) {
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
    private static Integer dayNumber(Object value) {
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
