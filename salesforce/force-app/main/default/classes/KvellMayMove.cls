/**
 * Working out a center's move to People and access (docs/engineering/access-move.md, "What the move is given, and what
 * it answers"). move(facts, answers, now) says what must still be answered, the access records the center would have,
 * and who opens each location today and after, with why for every difference. Rust (core/engine/access) and JavaScript
 * (core/door/moveAccess.ts) answer it too, all three held to core/door/cases/staticresources/KvellAccessMoveCases.json.
 *
 * Nothing calls it yet. It reads nothing from Salesforce, saves nothing, and changes nothing it is given. Who opens a
 * location after the move is asked of the access question (KvellMay) on the very records that would be saved, and why
 * someone no longer does is worked out from the facts and the answers alone. So a mistake in making the records shows
 * as a difference nobody can explain, and stops the move.
 * Ids, names and answers are compared with equals, or as the keys of a Set or Map, since == on text ignores capitals.
 */
public with sharing class KvellMayMove {
    /** What can be asked, in the order it is. */
    private static final List<String> IN_ORDER = new List<String>{ 'keep', 'place', 'super', 'nameSuper', 'one', 'same', 'gain', 'zone', 'name', 'title', 'location', 'comeIn' };
    /** Why someone opens a location, in the order it is said; each of Salesforce's own stands alone. */
    private static final List<String> REASONS_THERE_ARE = new List<String>{ 'old', 'owns', 'everyone', 'chosen' };
    private static final Set<String> SALESFORCES = new Set<String>{ 'salesforce', 'look' };
    private static final Set<String> ALL_REASONS = new Set<String>{ 'old', 'owns', 'everyone', 'chosen', 'salesforce', 'look' };
    private static final Set<String> USES_THERE_ARE = new Set<String>{ 'yes', 'unknown', 'otherSet', 'no' };
    private static final Set<String> PLACES_THERE_ARE = new Set<String>{ 'inCharge', 'letIn', 'leaveOut' };
    private static final Set<String> ACCOUNTS_THERE_ARE = new Set<String>{ 'salesforce', 'cloudflare' };
    /** Why someone lost a location, in the order it is recorded. */
    private static final List<String> LOST_BY = new List<String>{ 'leftOut', 'notSuper', 'noName' };
    private static final String WHOLE_CENTER = 'Whole center';
    private static final String DEPARTMENT_ADMIN = 'Department admin';
    /** The longest title a position may have, and name the top part may be given, in UTF-16 units. */
    private static final Integer LONGEST = 80;
    /** The most one `moved` entry holds, so it fits in one long text field: every part, user, position, holder, let-in and location lost counts one. */
    private static final Integer MOST_IN_ENTRY = 400;

    /** Something given isn't the page's shape. */
    private class UnreadableException extends Exception {}

    private class Place {
        String id;
        String name;
        String zone;
    }

    private class Person {
        String id;
        String name;
        String email;
        String uses;
        Boolean old;
        /** The account mail runs as, or whoever is making the move: asked about when they open something. */
        Boolean isAsked;
        Boolean cameIn;
        /** Why they open each location today, by location; empty when they open none. */
        Map<String, List<Object>> today = new Map<String, List<Object>>();
    }

    // ---------- what it was given ----------

    private final List<Place> places = new List<Place>();
    /** The ids of the locations that have one, in order. */
    private final List<String> locations = new List<String>();
    private final List<Person> people = new List<Person>();
    /** The locations somebody opens today. */
    private final Set<String> opened = new Set<String>();
    /** What still names each person who can't use Kvell, by pairOf. */
    private final Set<String> unusable = new Set<String>();
    private final Map<String, Boolean> keeps;
    private final Map<String, Boolean> supers;
    /** By pairOf. */
    private final Map<String, String> saidPlaces = new Map<String, String>();
    /** By pairOf. */
    private final Set<String> gains = new Set<String>();
    /** The titles typed, by location; the whole center's is under empty text. */
    private final Map<String, String> titles = new Map<String, String>();
    /** Each two people said to be one, or not: { a, b, yes }. */
    private final List<List<Object>> sames = new List<List<Object>>();
    private final Boolean oneIsEnough;
    private final String zoneSaid;
    private final String nameSaid;
    private final String day;
    private final String moment;
    private final String newId;
    private final String runner;
    private final String accountKind;

    // ---------- what is worked out ----------

    /** What must be answered, by what it is. */
    private final Map<String, List<Object>> asks = new Map<String, List<Object>>();
    /** Those brought over, in order. */
    private final List<Person> over = new List<Person>();
    /** Those with something still to answer about them: they are in none of the records. */
    private final Set<String> waiting = new Set<String>();
    /** Holders of the old permission confirmed as super admins, and so in charge of the whole center. */
    private final Set<String> confirmed = new Set<String>();
    /** Who is in charge of each location, and who is let in to it, in order. */
    private final Map<String, List<String>> inChargeAt = new Map<String, List<String>>();
    private final Map<String, List<String>> letInAt = new Map<String, List<String>>();
    private final List<Object> leftOut = new List<Object>();
    /** How many ids were made: each is the new id, then -1, -2 and so on. */
    private Integer made = 0;
    /** The names a title may not hold, each with a quick look for it; null until a title is typed. */
    private Map<String, Pattern> fullNames;
    private final List<Object> entries = new List<Object>();
    /** The `moved` entry being filled, and how much more it takes. */
    private Map<String, Object> filling;
    private Integer room = 0;

    /**
     * Works out the whole move: { Stop, Ask, Center, Entries, Opens, NotOver, Nobody }, or { Stop: 'unreadable' } alone when something
     * given isn't the page's shape. It never throws.
     */
    public static Map<String, Object> move(Map<String, Object> facts, Map<String, Object> answers, Map<String, Object> now) {
        try {
            return new KvellMayMove(facts, answers, now).worked();
        } catch (Exception e) {
            // Unreadable, or an error nobody knows of: either way nothing is moved.
            return new Map<String, Object>{ 'Stop' => 'unreadable' };
        }
    }

    // ---------- reading what it is given ----------

    private KvellMayMove(Map<String, Object> facts, Map<String, Object> answers, Map<String, Object> now) {
        must(facts != null && answers != null && now != null);
        must(KvellMay.dayNumber(now.get('day')) != null && now.get('at') instanceof String);
        day = (String) now.get('day');
        moment = (String) now.get('at');
        newId = idIn(now.get('id'));
        runner = idIn(now.get('by'));
        accountKind = oneOf(now.get('account'), ACCOUNTS_THERE_ARE);
        readFacts(facts);
        keeps = yesOrNoIn(answers.get('Keep'));
        supers = yesOrNoIn(answers.get('Supers'));
        for (Map<String, Object> said : answersIn(answers.get('Places'))) {
            String pair = pairOf(idIn(said.get('User')), idIn(said.get('Location')));
            must(!saidPlaces.containsKey(pair));
            saidPlaces.put(pair, oneOf(said.get('As'), PLACES_THERE_ARE));
        }
        for (Map<String, Object> gain : answersIn(answers.get('Gains'))) {
            must(gains.add(pairOf(idIn(gain.get('User')), idIn(gain.get('Location')))));
        }
        for (Map<String, Object> said : answersIn(answers.get('Titles'))) {
            String location = textIn(said.get('Location'));
            must(said.get('Title') instanceof String && (location == null || location.length() > 0));
            String key = location == null ? '' : location;
            must(!titles.containsKey(key));
            titles.put(key, (String) said.get('Title'));
        }
        Set<String> together = new Set<String>();
        for (Map<String, Object> said : answersIn(answers.get('Same'))) {
            must(said.get('Users') instanceof List<Object>);
            List<Object> two = (List<Object>) said.get('Users');
            must(two.size() == 2);
            String a = idIn(two[0]);
            String b = idIn(two[1]);
            must(!a.equals(b) && !together.contains(pairOf(b, a)) && together.add(pairOf(a, b)));
            sames.add(new List<Object>{ a, b, trueOrFalse(said.get('Yes')) });
        }
        oneIsEnough = answers.get('One') != null && trueOrFalse(answers.get('One'));
        zoneSaid = KvellMay.idOf(textIn(answers.get('Zone')));
        nameSaid = textIn(answers.get('Name'));
    }

    private void readFacts(Map<String, Object> facts) {
        Set<String> placeIds = new Set<String>();
        for (Map<String, Object> given : recordsIn(facts.get('Locations'))) {
            Place place = new Place();
            place.id = KvellMay.idOf(textIn(given.get('Id')));
            place.name = nameIn(given.get('Name'));
            place.zone = KvellMay.idOf(textIn(given.get('Zone')));
            places.add(place);
            if (place.id == null) continue;
            must(placeIds.add(place.id) && !isMade(place.id));
            locations.add(place.id);
        }
        Map<String, Person> personOf = new Map<String, Person>();
        for (Map<String, Object> given : recordsIn(facts.get('People'))) {
            Person person = personIn(given);
            must(!personOf.containsKey(person.id) && !isMade(person.id));
            personOf.put(person.id, person);
            people.add(person);
        }
        // Each list of reasons there is, kept once: many people open many locations for the same few.
        Map<String, List<Object>> reasonLists = new Map<String, List<Object>>();
        for (Map<String, Object> given : recordsIn(facts.get('Opens'))) {
            Person person = personOf.get(idIn(given.get('User')));
            String location = idIn(given.get('Location'));
            must(person != null && !person.uses.equals('no') && placeIds.contains(location) && !person.today.containsKey(location));
            person.today.put(location, reasonsIn(given.get('How'), reasonLists));
            opened.add(location);
        }
        for (Map<String, Object> given : recordsIn(facts.get('Unusable'))) {
            Person person = personOf.get(idIn(given.get('User')));
            String location = textIn(given.get('Location'));
            must(person != null && person.uses.equals('no') && (location == null || placeIds.contains(location)));
            must(unusable.add(pairOf(person.id, location)));
        }
        for (Map<String, Object> given : recordsIn(facts.get('Shares'))) {
            must(KvellMay.idOf(given.get('Id')) != null && placeIds.contains(idIn(given.get('Location'))) && given.get('To') instanceof String);
        }
    }

    private static Person personIn(Map<String, Object> given) {
        must(given.get('Through') instanceof List<Object>);
        for (Object through : (List<Object>) given.get('Through')) must(through instanceof String);
        textIn(given.get('Changed')); // only shown, and still text or nothing
        Boolean isMail = trueOrFalse(given.get('Mail'));
        Boolean isRunner = trueOrFalse(given.get('Runner'));
        Person person = new Person();
        person.id = idIn(given.get('Id'));
        person.name = nameIn(given.get('Name'));
        person.email = KvellMay.idOf(textIn(given.get('Email')));
        person.uses = oneOf(given.get('Uses'), USES_THERE_ARE);
        person.old = trueOrFalse(given.get('Old'));
        person.isAsked = isMail || isRunner;
        person.cameIn = trueOrFalse(given.get('CameIn'));
        return person;
    }

    /** Every reason that is so, in order; or one of Salesforce's own alone. The list answered is one of `known`, never the one given. */
    private static List<Object> reasonsIn(Object given, Map<String, List<Object>> known) {
        must(given instanceof List<Object>);
        List<Object> reasons = (List<Object>) given;
        String key = '';
        // Only the words there are, so no two lists have one key.
        for (Object reason : reasons) key += oneOf(reason, ALL_REASONS) + ' ';
        if (known.containsKey(key)) return known.get(key);
        List<Object> read = new List<Object>();
        if (reasons.size() == 1 && SALESFORCES.contains(idIn(reasons[0]))) {
            read.add(reasons[0]);
        } else {
            for (String reason : REASONS_THERE_ARE) {
                if (read.size() < reasons.size() && reason.equals(idIn(reasons[read.size()]))) read.add(reason);
            }
        }
        must(!read.isEmpty() && read.size() == reasons.size());
        known.put(key, read);
        return read;
    }

    /** What can't be read ends it here: move answers "unreadable". */
    private static void must(Boolean isSo) {
        if (!isSo) throw new UnreadableException('unreadable');
    }

    private static List<Map<String, Object>> recordsIn(Object given) {
        must(given instanceof List<Object>);
        List<Map<String, Object>> found = KvellMay.records(given);
        must(found.size() == ((List<Object>) given).size()); // KvellMay.records skips what isn't a record
        return found;
    }

    /** A list of answers: none when it isn't there. */
    private static List<Map<String, Object>> answersIn(Object given) {
        return given == null ? new List<Map<String, Object>>() : recordsIn(given);
    }

    private static Map<String, Boolean> yesOrNoIn(Object given) {
        Map<String, Boolean> found = new Map<String, Boolean>();
        for (Map<String, Object> said : answersIn(given)) {
            String who = idIn(said.get('User'));
            must(!found.containsKey(who));
            found.put(who, trueOrFalse(said.get('Yes')));
        }
        return found;
    }

    private static String idIn(Object given) {
        String id = KvellMay.idOf(given);
        must(id != null);
        return id;
    }

    /** Text, or null for nothing. */
    private static String textIn(Object given) {
        must(given == null || given instanceof String);
        return (String) given;
    }

    /** A name, or null for one with nothing in it. */
    private static String nameIn(Object given) {
        String name = textIn(given);
        return saysSomething(name) ? name : null;
    }

    private static Boolean trueOrFalse(Object given) {
        must(given instanceof Boolean);
        return (Boolean) given;
    }

    private static String oneOf(Object given, Set<String> known) {
        String text = idIn(given);
        must(known.contains(text));
        return text;
    }

    /** Something in it besides spaces, tabs and line breaks. String.isBlank takes other characters for nothing too. */
    private static Boolean saysSomething(String text) {
        return text != null && !Pattern.matches('[ \\t\\n\\r]*', text);
    }

    private Boolean isMade(String id) {
        return id.equals(newId) || id.startsWith(newId + '-');
    }

    /** A person and a location (or another person) as one key, the same for no other two: the first one's length says where it ends. */
    private static String pairOf(String first, String second) {
        return first.length() + ':' + first + (second == null ? '' : second);
    }

    // ---------- what is decided about each person ----------

    private void ask(String what, Map<String, Object> about) {
        if (!asks.containsKey(what)) asks.put(what, new List<Object>());
        about.put('What', what);
        asks.get(what).add(about);
    }

    /** Only Salesforce lets them open or look at it. */
    private static Boolean isSalesforces(List<Object> how) {
        return SALESFORCES.contains((String) how[0]);
    }

    /** What opens it to them besides the old permission, or null. */
    private static String besidesOld(List<Object> how) {
        for (Object reason : how) {
            if (!'old'.equals((String) reason)) return (String) reason;
        }
        return null;
    }

    /** Decides one person: brought over, left out, or in none of the records until what is asked about them is answered. */
    private void decide(Person person) {
        if (person.name == null || person.uses.equals('no')) return;
        Boolean keep = keeps.get(person.id);
        if (keep == false) {
            leftOut.add(person.id);
            return;
        }
        Boolean mustBeKept = person.uses.equals('unknown') || (person.isAsked && !person.today.isEmpty());
        if (person.uses.equals('otherSet') || (mustBeKept && keep == null)) {
            ask('keep', new Map<String, Object>{ 'User' => person.id });
            waiting.add(person.id);
            return;
        }
        if (person.old) {
            Boolean isSuper = supers.get(person.id);
            if (isSuper == null) {
                ask('super', new Map<String, Object>{ 'User' => person.id });
                waiting.add(person.id);
                return;
            }
            if (isSuper) {
                confirmed.add(person.id);
                over.add(person);
                return;
            }
        }
        if (person.today.isEmpty()) return;
        List<String> inCharge = new List<String>();
        List<String> letIn = new List<String>();
        for (String location : locations) {
            List<Object> how = person.today.get(location);
            if (how == null) continue;
            String other = besidesOld(how);
            if (other == null) continue;
            String said = saidPlaces.get(pairOf(person.id, location));
            if (isSalesforces(how)) {
                if ('letIn'.equals(said)) {
                    letIn.add(location);
                } else if (!'leaveOut'.equals(said)) {
                    ask('place', new Map<String, Object>{ 'User' => person.id, 'Location' => location });
                    waiting.add(person.id);
                }
            } else if ('letIn'.equals(said) || ('chosen'.equals(other) && !'inCharge'.equals(said))) {
                letIn.add(location);
            } else {
                inCharge.add(location);
            }
        }
        if (waiting.contains(person.id)) return;
        if (inCharge.isEmpty() && letIn.isEmpty()) {
            leftOut.add(person.id); // left with nothing: they count as nobody new afterwards
            return;
        }
        for (String location : inCharge) inChargeAt.get(location).add(person.id);
        for (String location : letIn) letInAt.get(location).add(person.id);
        over.add(person);
    }

    /** Why someone with nothing left to answer, who opens a location today, won't: from the facts and the answers alone; null when nothing given says. */
    private String whyLost(Person person, String location) {
        if (person.name == null) return 'noName';
        if (keeps.get(person.id) == false) return 'leftOut';
        List<Object> how = person.today.get(location);
        if (isSalesforces(how) && 'leaveOut'.equals(saidPlaces.get(pairOf(person.id, location)))) return 'leftOut';
        Boolean isAble = person.uses.equals('yes') || person.uses.equals('unknown');
        return isAble && person.old && supers.get(person.id) == false && besidesOld(how) == null ? 'notSuper' : null;
    }

    /** Capitals A to Z aside. */
    private static String plain(String text) {
        List<Integer> chars = text.getChars();
        for (Integer i = 0; i < chars.size(); i++) {
            if (chars[i] >= 65 && chars[i] <= 90) chars[i] = chars[i] + 32;
        }
        return String.fromCharArray(chars);
    }

    /**
     * Who is one person: for everyone, the place in `people` of the one who stands for them, the same for all who are one; and asks about
     * each two it must. What was said is joined over everyone, since two brought over can be one person by way of someone who isn't.
     */
    private List<Integer> samePeople() {
        List<Integer> stands = new List<Integer>();
        Map<String, Integer> placeOf = new Map<String, Integer>();
        for (Integer i = 0; i < people.size(); i++) {
            stands.add(i);
            placeOf.put(people[i].id, i);
        }
        // By the first of two, the others they were said not to be.
        Map<Integer, Set<Integer>> notSame = new Map<Integer, Set<Integer>>();
        for (List<Object> said : sames) {
            Integer a = placeOf.get((String) said[0]);
            Integer b = placeOf.get((String) said[1]);
            if (a == null || b == null) continue;
            if (!((Boolean) said[2])) {
                Integer lower = Math.min(a, b);
                if (!notSame.containsKey(lower)) notSame.put(lower, new Set<Integer>());
                notSame.get(lower).add(Math.max(a, b));
                continue;
            }
            Integer one = stands[a];
            Integer other = stands[b];
            for (Integer i = 0; i < stands.size(); i++) {
                Integer stand = stands[i];
                if (stand == other) stands[i] = one;
            }
        }
        // Of those brought over: the ones with one name, or one email, by it; and who stands for two or more of them.
        Map<String, List<Integer>> alike = new Map<String, List<Integer>>();
        Set<Integer> standing = new Set<Integer>();
        Set<Integer> matters = new Set<Integer>();
        for (Person person : over) {
            Integer place = placeOf.get(person.id);
            if (!standing.add(stands[place])) matters.add(stands[place]);
            for (String key : looksOf(person)) {
                if (!alike.containsKey(key)) alike.put(key, new List<Integer>());
                alike.get(key).add(place);
            }
        }
        Set<String> overIds = new Set<String>();
        for (Person person : over) overIds.add(person.id);
        for (Integer a = 0; a < people.size(); a++) {
            Set<Integer> no = notSame.containsKey(a) ? notSame.get(a) : new Set<Integer>();
            Set<Integer> others = new Set<Integer>(no);
            if (overIds.contains(people[a].id)) {
                for (String key : looksOf(people[a])) others.addAll(alike.get(key));
            }
            List<Integer> inOrder = new List<Integer>(others);
            inOrder.sort();
            Integer mine = stands[a];
            for (Integer b : inOrder) {
                if (b <= a) continue;
                Integer theirs = stands[b];
                // Said to be two people, but one by the other answers; or alike, and nothing says.
                Boolean mustAsk = mine == theirs ? no.contains(b) && matters.contains(mine) : !no.contains(b);
                if (mustAsk) ask('same', new Map<String, Object>{ 'Users' => new List<Object>{ people[a].id, people[b].id } });
            }
        }
        return stands;
    }

    /** What makes someone brought over look like another: their name, and their email when they have one. */
    private static List<String> looksOf(Person person) {
        List<String> keys = new List<String>{ 'name ' + plain(person.name) };
        if (person.email != null) keys.add('email ' + plain(person.email));
        return keys;
    }

    // ---------- titles ----------

    /** The title typed, or the words filled in; one that can't be used is asked for again. A null location is the whole center. */
    private String titleAt(String location) {
        String otherwise = location == null ? WHOLE_CENTER : DEPARTMENT_ADMIN;
        String title = titles.get(location == null ? '' : location);
        if (title == null || title.equals(otherwise)) return otherwise;
        if (saysSomething(title) && title.length() <= LONGEST && !namesSomeone(title)) return title;
        ask('title', new Map<String, Object>{ 'Location' => location });
        return otherwise;
    }

    /**
     * Whether a title holds the full name (of two words or more) of anyone in the facts, found as an erasure finds one (HIST-30). When the
     * check for adding a position is here too (KvellErase.namesSomeone), this should be that one.
     */
    private Boolean namesSomeone(String title) {
        if (fullNames == null) {
            fullNames = new Map<String, Pattern>();
            for (Person person : people) {
                if (person.name != null && !fullNames.containsKey(person.name)) fullNames.put(person.name, quickLook(person.name));
            }
        }
        for (String name : fullNames.keySet()) {
            Pattern quick = fullNames.get(name);
            if (quick != null && quick.matcher(title).find() && !KvellErase.wholeNameAt(title, KvellErase.wordsOf(name)).isEmpty()) return true;
        }
        return false;
    }

    /**
     * Finds this name's words wherever they are written, in any capitals, whole or not; null for a name of one word. It is quick, and only
     * ever finds too much: an erasure's own look goes a character at a time, too slow for every title and every name.
     */
    private static Pattern quickLook(String name) {
        String space = '[\\t-\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]+';
        List<String> words = new List<String>();
        for (String word : name.split(space)) {
            if (word.length() == 0) continue;
            String quoted = Pattern.quote(word.replace('\u2018', '\'').replace('\u2019', '\''));
            words.add(quoted.replace('\'', '\\E[\'\\u2018\\u2019]\\Q'));
        }
        return words.size() < 2 ? null : Pattern.compile('(?iu)' + String.join(words, space));
    }

    // ---------- the records ----------

    private String nextId() {
        made++;
        return newId + '-' + made;
    }

    private Map<String, Object> holderOf(String user) {
        return new Map<String, Object>{ 'User' => user, 'From' => day, 'To' => null };
    }

    private Map<String, Object> positionAt(String location, List<String> users) {
        List<Object> holders = new List<Object>();
        for (String user : users) holders.add(holderOf(user));
        String title = titleAt(location);
        return new Map<String, Object>{ 'Id' => nextId(), 'Part' => location == null ? newId : location, 'Title' => title, 'Holders' => holders };
    }

    private Map<String, Object> worked() {
        for (String location : locations) {
            inChargeAt.put(location, new List<String>());
            letInAt.put(location, new List<String>());
        }
        for (Person person : people) decide(person);
        // Everyone is brought over or isn't. What rests on that is asked only then.
        Boolean isSettled = waiting.isEmpty();

        // The records, their ids made in this order: the top part, persons, positions, let-ins.
        List<Integer> stands = samePeople();
        // By who stands for them.
        Map<Integer, String> personIds = new Map<Integer, String>();
        List<Object> users = new List<Object>();
        List<String> superIds = new List<String>();
        Set<String> superPersons = new Set<String>();
        Boolean hasOneComeIn = false;
        Set<String> overIds = new Set<String>();
        for (Person person : over) overIds.add(person.id);
        for (Integer i = 0; i < people.size(); i++) {
            Person person = people[i];
            if (!overIds.contains(person.id)) continue;
            if (!personIds.containsKey(stands[i])) personIds.put(stands[i], nextId());
            String personId = personIds.get(stands[i]);
            Boolean isSuper = confirmed.contains(person.id) || (isSettled && confirmed.isEmpty() && supers.get(person.id) == true);
            users.add(new Map<String, Object>{ 'Id' => person.id, 'Person' => personId, 'Super' => isSuper, 'Removed' => false });
            if (!isSuper) continue;
            superIds.add(person.id);
            superPersons.add(personId);
            if (person.cameIn) hasOneComeIn = true;
        }
        List<Object> positions = new List<Object>();
        List<String> ofAll = new List<String>();
        for (Person person : over) {
            if (confirmed.contains(person.id)) ofAll.add(person.id);
        }
        positions.add(positionAt(null, ofAll));
        for (String location : locations) positions.add(positionAt(location, inChargeAt.get(location)));
        List<Object> letIns = new List<Object>();
        for (String location : locations) {
            for (String user : letInAt.get(location)) {
                Map<String, Object> letIn = holderOf(user);
                letIn.put('Id', nextId());
                letIn.put('Part', location);
                letIns.add(letIn);
            }
        }
        List<Object> parts = new List<Object>{ new Map<String, Object>{ 'Id' => newId, 'Name' => topName(), 'Under' => null } };
        for (String location : locations) parts.add(new Map<String, Object>{ 'Id' => location, 'Under' => newId });
        Map<String, Object> center = new Map<String, Object>{
            'zone' => centerZone(), 'parts' => parts, 'users' => users, 'positions' => positions, 'letIns' => letIns, 'leftOut' => leftOut
        };

        // What each person loses, by why and then by location.
        Map<String, List<Object>> losses = new Map<String, List<Object>>();
        List<Object> comparison = compare(center, losses);

        if (isSettled) {
            if (superIds.isEmpty()) ask('nameSuper', new Map<String, Object>());
            else if (!hasOneComeIn) ask('comeIn', new Map<String, Object>());
            if (superPersons.size() == 1 && !oneIsEnough) ask('one', new Map<String, Object>());
        }
        for (Place place : places) {
            if (place.id == null || place.name == null) ask('location', new Map<String, Object>{ 'Location' => place.id });
        }
        enterMoved(center, losses);
        for (String user : superIds) {
            Map<String, Object> named = startEntry('named');
            named.put('User', user);
            named.put('Account', accountKind);
        }
        List<Object> asked = new List<Object>();
        for (String what : IN_ORDER) {
            if (asks.containsKey(what)) asked.addAll(asks.get(what));
        }
        return new Map<String, Object>{
            'Stop' => asked.isEmpty() && hasUnexplained(comparison) ? 'unexplained' : null,
            'Ask' => asked, 'Center' => center, 'Entries' => entries, 'Opens' => comparison, 'NotOver' => notOver(), 'Nobody' => nobody()
        };
    }

    /** The name answered, or the only location's; null when it must be asked for. */
    private String topName() {
        String name = nameSaid;
        if (name == null && places.size() == 1) name = places[0].name;
        else if (name != null && (!saysSomething(name) || name.length() > LONGEST)) name = null;
        if (name == null) ask('name', new Map<String, Object>());
        return name;
    }

    /** The locations' time zone when they all have the same, or the one answered; null when it must be asked for. */
    private String centerZone() {
        String theirs = places.isEmpty() ? null : places[0].zone;
        for (Place place : places) {
            if (theirs != null && !theirs.equals(place.zone)) theirs = null;
        }
        String zone = theirs == null ? zoneSaid : theirs;
        if (zone == null) ask('zone', new Map<String, Object>());
        return zone;
    }

    // ---------- the comparison ----------

    /**
     * Who opens what, today and after. How they will is asked as the doors' openers are (KvellPeople.openers): of the records whole, then
     * without the let-ins, and then with every part apart. The question answers for every location at once, so it is asked three times in all.
     */
    private List<Object> compare(Map<String, Object> center, Map<String, List<Object>> losses) {
        Map<String, Object> held = center.clone();
        held.put('letIns', new List<Object>());
        List<Object> alone = new List<Object>();
        for (Map<String, Object> part : KvellMay.records(center.get('parts'))) {
            alone.add(new Map<String, Object>{ 'Id' => part.get('Id'), 'Under' => null });
        }
        Map<String, Object> apart = held.clone();
        apart.put('parts', alone);
        Set<String> asked = new Set<String>(locations);
        Map<String, Set<String>> all = KvellMay.whoOpens(center, asked, day);
        Map<String, Set<String>> byPosition = KvellMay.whoOpens(held, asked, day);
        Map<String, Set<String>> byItsOwn = KvellMay.whoOpens(apart, asked, day);

        List<Object> found = new List<Object>();
        for (String location : locations) {
            Set<String> opensIt = all.get(location);
            Set<String> holdsIt = byPosition.get(location);
            Set<String> inCharge = byItsOwn.get(location);
            for (Person person : people) {
                List<Object> how = person.today.get(location);
                String after = null;
                if (opensIt.contains(person.id)) after = inCharge.contains(person.id) ? 'inCharge' : (holdsIt.contains(person.id) ? 'above' : 'letIn');
                if (how == null && after == null) continue;
                Map<String, Object> row = new Map<String, Object>{ 'User' => person.id, 'Location' => location, 'Today' => how == null ? new List<Object>() : how, 'After' => after };
                found.add(row);
                if (how == null) {
                    Boolean isYes = gains.contains(pairOf(person.id, location));
                    if (!isYes) ask('gain', new Map<String, Object>{ 'User' => person.id, 'Location' => location });
                    row.put('Why', isYes ? 'gain' : null);
                } else if (after == null) {
                    String lostBy = waiting.contains(person.id) ? null : whyLost(person, location);
                    row.put('Why', lostBy);
                    if (lostBy == null) continue;
                    String key = pairOf(lostBy, person.id);
                    if (!losses.containsKey(key)) losses.put(key, new List<Object>());
                    losses.get(key).add(location);
                }
            }
        }
        return found;
    }

    private static Boolean hasUnexplained(List<Object> comparison) {
        for (Map<String, Object> row : KvellMay.records(comparison)) {
            if (row.containsKey('Why') && row.get('Why') == null) return true;
        }
        return false;
    }

    /** Everyone who can't use Kvell, or has no name, with the locations that still name them or that they open today. */
    private List<Object> notOver() {
        List<Object> found = new List<Object>();
        for (Person person : people) {
            Boolean isOff = person.uses.equals('no');
            if (!isOff && person.name != null) continue;
            List<Object> theirs = new List<Object>();
            for (String location : locations) {
                if (person.today.containsKey(location) || unusable.contains(pairOf(person.id, location))) theirs.add(location);
            }
            found.add(new Map<String, Object>{ 'User' => person.id, 'Why' => isOff ? 'off' : 'noName', 'Locations' => theirs });
        }
        return found;
    }

    /** The locations nobody opens today. */
    private List<Object> nobody() {
        List<Object> found = new List<Object>();
        for (String location : locations) {
            if (!opened.contains(location)) found.add(location);
        }
        return found;
    }

    // ---------- the first entries of the access record ----------

    private Map<String, Object> startEntry(String what) {
        Map<String, Object> entry = new Map<String, Object>{ 'At' => moment, 'By' => runner, 'What' => what };
        entries.add(entry);
        return entry;
    }

    /** This list of the `moved` entry the next thing goes in, which is a new one when the last is full. */
    private List<Object> nextIn(String name) {
        if (room == 0) {
            filling = startEntry('moved');
            room = MOST_IN_ENTRY;
        }
        room--;
        if (!filling.containsKey(name)) filling.put(name, new List<Object>());
        return (List<Object>) filling.get(name);
    }

    /** The `moved` entries: everything in the records, and what was lost, in as many as it takes. A position, or what someone lost, that goes on in the next is named there again. */
    private void enterMoved(Map<String, Object> center, Map<String, List<Object>> losses) {
        for (Object part : (List<Object>) center.get('parts')) nextIn('Parts').add(part);
        for (Object user : (List<Object>) center.get('users')) nextIn('Users').add(user);
        for (Map<String, Object> position : KvellMay.records(center.get('positions'))) {
            List<Object> holders = withNone(position, nextIn('Positions'));
            for (Object holder : (List<Object>) position.get('Holders')) {
                List<Object> here = nextIn('Positions');
                if (here.isEmpty()) holders = withNone(position, here);
                holders.add(holder);
            }
        }
        for (Object letIn : (List<Object>) center.get('letIns')) nextIn('LetIns').add(letIn);
        for (Person person : people) {
            for (String lostBy : LOST_BY) {
                List<Object> lost = losses.get(pairOf(lostBy, person.id));
                if (lost == null) continue;
                List<Object> parts = null;
                for (Object location : lost) {
                    List<Object> here = nextIn('LeftOut');
                    if (parts == null || here.isEmpty()) {
                        parts = new List<Object>();
                        here.add(new Map<String, Object>{ 'User' => person.id, 'Parts' => parts, 'Why' => lostBy });
                    }
                    parts.add(location);
                }
            }
        }
    }

    /** Adds this position with nobody in it to an entry's list, and answers the list its holders go in. */
    private static List<Object> withNone(Map<String, Object> position, List<Object> entryList) {
        Map<String, Object> named = position.clone();
        List<Object> holders = new List<Object>();
        named.put('Holders', holders);
        entryList.add(named);
        return holders;
    }
}
