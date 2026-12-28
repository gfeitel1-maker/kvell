/**
 * Changes to access (docs/engineering/access-changes.md): asking, deciding, ending, removing, taking a name out, stepping down,
 * and a super admin having seen what was done from the account.
 * change(center, asker, change, now) takes a center's access records and answers what they are after one change,
 * or why not. Rust (core/engine/access) and JavaScript (core/door/changeAccess.ts) answer it too, all three held
 * to core/door/cases/staticresources/KvellAccessChangeCases.json. Who may do each is KvellMay's to say, always;
 * this says what a change does.
 *
 * KvellPeople calls it, and KvellAccessParts uses what it takes out, puts in and keeps with. It reads and saves nothing in Salesforce, and never throws: what it can't read is
 * 'unreadable'. Only one of Salesforce's own limits (time, memory, depth), which Apex can't catch, could stop it, and
 * then nothing is saved. change works on a copy of the records, so what it is given stays as it was, and changing what it
 * answers never changes that either; changeGiven works on what it is given. A field that is missing isn't one that is null (containsKey, not get).
 * nameSuper is the way back in (docs/engineering/access-move.md), for KvellWayBack alone: no change anyone can ask for, so change never comes to it.
 * Ids and names are compared with equals, or as the keys of a Set or Map, since == on text ignores capitals in Apex.
 */
public with sharing class KvellMayChange {
    private static final String UNREADABLE = 'unreadable';
    private static final String NOT_ALLOWED = 'notAllowed';
    private static final String GONE = 'gone';
    private static final String LAST_SUPER_ADMIN = 'lastSuperAdmin';

    private static final Set<String> CHANGES = new Set<String>{ 'ask', 'decide', 'withdraw', 'end', 'remove', 'eraseName', 'stepDown', 'addPosition', 'seen' };
    public static final List<String> LISTS_WITH_IDS = new List<String>{ 'parts', 'users', 'positions', 'letIns', 'requests' };
    /** The fields each kind of request uses. The ask names each the same, but for its first letter, a small one. */
    private static final Map<String, List<String>> WANTS = new Map<String, List<String>>{
        'hold' => new List<String>{ 'Position', 'User', 'SameAs', 'From', 'To' },
        'letIn' => new List<String>{ 'Part', 'User', 'SameAs', 'From', 'To' },
        'super' => new List<String>{ 'User', 'SameAs' },
        'place' => new List<String>{ 'Part', 'Under' }
    };
    private static final List<String> REQUEST_FIELDS = new List<String>{ 'Want', 'Part', 'Position', 'Under', 'User', 'SameAs', 'From', 'To', 'AskedBy', 'AskedAt' };
    /** What makes two requests the same one, and the fields of a request that name someone. */
    private static final List<String> SAME_REQUEST = new List<String>{ 'Want', 'Part', 'Position', 'Under', 'User' };
    private static final Set<String> NAMING_SOMEONE = new Set<String>{ 'AskedBy', 'User', 'SameAs' };
    private static final Integer LONGEST_TITLE = 80;
    /** The most requests that may wait: one sign-in's; everyone's; and everyone's where a super admin asks, who so always has places nobody else can fill. So nobody can ask until the page that decides on them is too large to open. */
    private static final Integer MOST_BY_ONE = 100;
    private static final Integer MOST_IN_ALL = 300;
    private static final Integer MOST_FOR_SUPERS = 400;

    /** What the change is made on: a copy, but for changeGiven. Every check, and every question, comes before anything in it is changed. */
    private final Map<String, Object> center;
    private final String asker;
    /** The change; decisions asks of one after another. */
    private Map<String, Object> change;
    private final Map<String, Object> now;
    private final Integer today;
    private final String newId;

    // The copy's own entries, by id, as they were before the change: those whose id no other entry holds.
    private final Map<String, Map<String, Object>> parts;
    private final Map<String, Map<String, Object>> positions;
    private final Map<String, Map<String, Object>> requests;
    private final Map<String, Map<String, Object>> everyone;
    /** The users who count, by id, and the asker's own entry: null when they don't count. */
    private final Map<String, Map<String, Object>> users;
    private final Map<String, Object> me;
    /** The id of every entry in `users`, whether it counts or not. */
    private final Set<String> listed = new Set<String>();

    // Read once, when first asked for, since decisions asks of hundreds of requests. All of it is asked before anything is changed.
    private KvellMay question;
    private Map<String, Map<String, Object>> known;
    /** The parts whoever asks has a holder entry or a let-in at whose time hasn't ended, by any sign-in of theirs. */
    private Set<String> standsAt;

    /** What a change made says: its entry in the access record, whether one super admin decided it alone, and what to warn of. */
    private Map<String, Object> entry;
    private Boolean alone = false;
    private String warn;
    /** The person a yes would be for, once whyNotYes has found nothing against it. */
    private String forPerson;

    /**
     * The records after the change, { ok: true, center, alone, warn }, or why it wasn't made, { ok: false, why }.
     * `asker` is the page's `by`, a word Apex keeps for itself.
     */
    public static Map<String, Object> change(Map<String, Object> center, String asker, Map<String, Object> change, Map<String, Object> now) {
        try {
            return changeGiven((Map<String, Object>) copyOf(center), asker, change, now);
        } catch (Exception e) {
            return refused(UNREADABLE); // as in changeGiven: nothing is known to come here
        }
    }

    /**
     * The same, made on the very records it is given, which are the answer's `center` when it is made: for a caller that read them for this
     * alone, since a copy of a large center's takes a good part of what Salesforce lets one call hold. Whatever it answers, use nothing given again but that.
     */
    public static Map<String, Object> changeGiven(Map<String, Object> center, String asker, Map<String, Object> change, Map<String, Object> now) {
        try {
            if (!canBeRead(center, change, now)) return refused(UNREADABLE);
            KvellMayChange one = new KvellMayChange(center, asker, change, now);
            String why = one.make();
            return why == null ? one.made() : refused(why);
        } catch (Exception e) {
            // Each value is checked before it is used, so nothing is known to come here. If something does, nothing is saved. One of Salesforce's limits is never caught here.
            return refused(UNREADABLE);
        }
    }

    /**
     * What this person's deciding yes to each entry in `requests`, saying back its own `SameAs`, would be now, in the list's order: 'yes',
     * 'alone', or 'no' when change would refuse it for any reason. The records are read once and nothing in them is changed.
     */
    public static List<String> decisions(Map<String, Object> center, String asker, Map<String, Object> now) {
        List<String> found = new List<String>();
        if (center == null || !(center.get('requests') instanceof List<Object>)) return found;
        List<Object> waiting = (List<Object>) center.get('requests');
        KvellMayChange one;
        try {
            if (canBeRead(center, act('decide'), now)) one = new KvellMayChange(center, asker, act('decide'), now);
            if (one != null && (one.me == null || !one.saysYes(act('runAccess')))) one = null;
        } catch (Exception e) {
            one = null; // as in change: nothing is known to come here
        }
        for (Object request : waiting) found.add(one == null || !(request instanceof Map<String, Object>) ? 'no' : one.decisionOn((Map<String, Object>) request));
        return found;
    }

    /**
     * The way back in: `user` is a super admin. Whether that may be is whoever calls this to have settled; here is only what it does, on the very
     * records it is given, as in changeGiven. Someone in `users` keeps what they have. Someone new, or removed before, comes with nothing: whatever
     * was left in their name goes first, and is said. `now` is { at, id, account }, and `by`, who ran it, where that is known. It answers { ok: true, center }, or { ok: false, why }.
     */
    public static Map<String, Object> nameSuper(Map<String, Object> center, String user, Map<String, Object> now) {
        try {
            if (!areReadable(center, now)) return refused(UNREADABLE);
            KvellMayChange one = new KvellMayChange(center, user, null, now);
            String why = one.nameAsker();
            if (why != null) return refused(why);
            addTo(center, 'record', one.entry);
            return new Map<String, Object>{ 'ok' => true, 'center' => center };
        } catch (Exception e) {
            return refused(UNREADABLE); // as in changeGiven: nothing is known to come here
        }
    }

    /** For nameSuper, where the one asked about is the one named: null when they now are a super admin, or the word for why not. */
    private String nameAsker() {
        String person = removedPerson(asker);
        Boolean isNew = KvellMay.idOf(asker) != null && !isInUsers(asker);
        if (me == null && person == null && !isNew) return 'unknownPerson';
        if (me != null && KvellMay.isSuper(me)) return 'already';
        entry = new Map<String, Object>{ 'At' => now.get('at'), 'What' => 'named', 'User' => asker, 'Account' => now.get('account'), 'WayBack' => true };
        if (now.get('by') != null) entry.put('By', now.get('by'));
        if (isNew) entry.put('NewPerson', true);
        if (person != null) entry.put('Back', true);
        if (me != null) {
            me.put('Super', true);
            return null;
        }
        Set<String> theirs = new Set<String>{ asker };
        takeAway(theirs);
        closeRequests(theirs, new Set<String>{ 'AskedBy' }, null);
        if (isNew) {
            addTo(center, 'users', new Map<String, Object>{ 'Id' => asker, 'Person' => newId, 'Super' => true, 'Removed' => false });
            return null;
        }
        everyone.get(asker).put('Super', true);
        everyone.get(asker).put('Removed', false);
        for (Map<String, Object> signIn : entriesOf(person)) signIn.remove('Erased'); // known by their name again, as after a yes
        return null;
    }

    private String decisionOn(Map<String, Object> asked) {
        try {
            Map<String, Object> request = requests.get(KvellMay.idOf(asked.get('Id')));
            if (request == null) return 'no';
            change = new Map<String, Object>{ 'do' => 'decide', 'request' => request.get('Id'), 'yes' => true, 'sameAs' => request.get('SameAs') };
            return whyNotYes(request) != null ? 'no' : alone ? 'alone' : 'yes';
        } catch (Exception e) {
            return 'no';
        }
    }

    private static Map<String, Object> refused(String why) {
        return new Map<String, Object>{ 'ok' => false, 'why' => why };
    }

    /** The first check of all: the records, the change and the moment can be read, and the new id is new. */
    private static Boolean canBeRead(Map<String, Object> center, Map<String, Object> change, Map<String, Object> now) {
        return change != null && areReadable(center, now) && KvellMay.dayNumber(now.get('day')) != null && CHANGES.contains(KvellMay.idOf(change.get('do')));
    }

    private static Boolean areReadable(Map<String, Object> center, Map<String, Object> now) {
        if (center == null || now == null) return false;
        String id = KvellMay.idOf(now.get('id'));
        if (!(now.get('at') instanceof String) || id == null) return false;
        if (!isListOrNothing(center.get('record')) || !hasItsLists(center)) return false;
        for (String name : LISTS_WITH_IDS) {
            for (Map<String, Object> held : KvellMay.records(center.get(name))) {
                if (id.equals(KvellMay.idOf(held.get('Id')))) return false;
                if (name.equals('users') && id.equals(KvellMay.idOf(held.get('Person')))) return false;
            }
        }
        return true;
    }

    /** Whether each list of the records is one, or isn't there. */
    public static Boolean hasItsLists(Map<String, Object> center) {
        for (String name : LISTS_WITH_IDS) if (!isListOrNothing(center.get(name))) return false;
        return true;
    }

    public static Boolean isListOrNothing(Object value) {
        return value == null || value instanceof List<Object>;
    }

    private KvellMayChange(Map<String, Object> center, String asker, Map<String, Object> change, Map<String, Object> now) {
        this.center = center;
        this.asker = asker;
        this.change = change;
        this.now = now;
        this.today = KvellMay.dayNumber(now.get('day'));
        this.newId = KvellMay.idOf(now.get('id'));
        this.parts = heldOnceIn('parts');
        this.positions = heldOnceIn('positions');
        this.requests = heldOnceIn('requests');
        this.everyone = heldOnceIn('users');
        this.users = KvellMay.counting(entries('users'));
        for (Map<String, Object> held : entries('users')) {
            if (KvellMay.idOf(held.get('Id')) != null) this.listed.add(KvellMay.idOf(held.get('Id')));
        }
        this.me = this.users.get(asker);
    }

    /** Makes the change on the copy: null when it is made, or the word for why not. */
    private String make() {
        if (me == null) return 'notAUser';
        String what = KvellMay.idOf(change.get('do'));
        if (what.equals('ask')) return ask();
        if (what.equals('decide')) return decide();
        if (what.equals('withdraw')) return withdraw();
        if (what.equals('end')) return endAccess();
        if (what.equals('remove')) return removePerson();
        if (what.equals('eraseName')) return eraseName();
        if (what.equals('stepDown')) return stepDown();
        if (what.equals('seen')) return seen();
        return addPosition();
    }

    private Map<String, Object> made() {
        addTo(center, 'record', entry);
        return new Map<String, Object>{ 'ok' => true, 'center' => center, 'alone' => alone, 'warn' => warn };
    }

    // ---------- the changes ----------

    private String ask() {
        String want = KvellMay.idOf(change.get('want'));
        if (want == null || !WANTS.containsKey(want)) return UNREADABLE;
        Map<String, Object> request = new Map<String, Object>{ 'Want' => want, 'AskedBy' => asker, 'AskedAt' => now.get('at') };
        for (String field : WANTS.get(want)) {
            Object value = change.get(field.uncapitalize());
            if (value != null) request.put(field, value);
        }
        if (namesNoPosition(request)) return KvellMay.isSuper(me) ? GONE : NOT_ALLOWED;
        if (!mayAsk(request)) return NOT_ALLOWED;
        if (goesUnderItself(request)) return 'loop';
        if (!isForSomeoneKnown(request)) return 'unknownPerson';
        if (!hasRightDates(request)) return 'badDates';
        if (isAlreadySo(request) || isWaiting(request)) return 'already';
        if (tooManyWait()) return 'tooMany';
        startEntry('asked');
        entry.putAll(request);
        // A map of its own, so the request and its entry in the access record are never one and the same.
        Map<String, Object> waiting = new Map<String, Object>{ 'Id' => newId };
        waiting.putAll(request);
        addTo(center, 'requests', waiting);
        return null;
    }

    private String decide() {
        if (!saysYes(act('runAccess'))) return NOT_ALLOWED;
        Map<String, Object> request = requests.get(KvellMay.idOf(change.get('request')));
        if (request == null) return GONE;
        Object yes = change.get('yes');
        if (!(yes instanceof Boolean)) return UNREADABLE;
        if (!((Boolean) yes)) {
            closeRequest(request, 'refused');
            return null;
        }
        String why = whyNotYes(request);
        if (why != null) return why;

        String want = KvellMay.idOf(request.get('Want'));
        String user = userOf(request);
        // Someone not in `users` yet, whom a yes adds, or someone removed, whom it brings back.
        Boolean isNew = user != null && !isInUsers(user);
        Boolean isBack = user != null && removedPerson(user) != null;
        closeRequest(request, 'approved');
        if (alone) entry.put('Alone', true);
        if (isNew && request.get('SameAs') == null) entry.put('NewPerson', true);
        if (isBack) entry.put('Back', true);
        if (isNew || isBack) {
            // Whatever was already there in their name goes first, so being added, or back, opens nothing.
            Set<String> theirs = new Set<String>{ user };
            takeAway(theirs);
            closeRequests(theirs, new Set<String>{ 'AskedBy' }, null);
        }
        if (isNew) {
            addTo(center, 'users', new Map<String, Object>{ 'Id' => user, 'Person' => forPerson, 'Super' => false, 'Removed' => false });
        } else if (isBack) {
            everyone.get(user).put('Super', false);
            everyone.get(user).put('Removed', false);
        }
        // Someone whose name was taken out is known by it again, by every sign-in of theirs: they are let in once more.
        if (isNew || isBack) for (Map<String, Object> theirs : entriesOf(forPerson)) theirs.remove('Erased');
        give(request, want, user);
        return null;
    }

    /** The ask's checks made again for a yes, as things are now: the word for the first that fails; null when none does, with `alone` and `forPerson` found. */
    private String whyNotYes(Map<String, Object> request) {
        String want = KvellMay.idOf(request.get('Want'));
        if (want == null || !WANTS.containsKey(want)) return UNREADABLE;
        if (namesNoPosition(request)) return GONE;
        if (!isForSomeoneKnown(request)) return 'unknownPerson';
        String user = userOf(request);
        Boolean isNew = user != null && !isInUsers(user);
        forPerson = personFor(request, user, isNew);
        String answer = decision(request, forPerson);
        if (answer.equals('no')) return NOT_ALLOWED;
        if (goesUnderItself(request)) return 'loop';
        if (!hasRightDates(request)) return 'badDates';
        if (isAlreadySo(request)) return 'already';
        if (isNew && !saysBack(request)) return 'whichPerson';
        alone = answer.equals('alone');
        return null;
    }

    /** Whom a request is for: an id for every want but place, which is for nobody, once isForSomeoneKnown has said yes. */
    private static String userOf(Map<String, Object> request) {
        return wants(request, 'place') ? null : KvellMay.idOf(request.get('User'));
    }

    private String withdraw() {
        Map<String, Object> request = requests.get(KvellMay.idOf(change.get('request')));
        if (request == null || !asker.equals(KvellMay.idOf(request.get('AskedBy')))) return GONE;
        closeRequest(request, 'withdrew');
        return null;
    }

    private String endAccess() {
        if (!saysYes(act('runAccess'))) return NOT_ALLOWED;
        Object positionGiven = change.get('position');
        Object letInGiven = change.get('letIn');
        if ((positionGiven == null) == (letInGiven == null)) return UNREADABLE;
        if (letInGiven != null) {
            Map<String, Object> letIn = heldOnceIn('letIns').get(KvellMay.idOf(letInGiven));
            if (letIn == null) return GONE;
            takeOut(center, 'letIns', new Set<String>{ 'Id' }, new Set<String>{ KvellMay.idOf(letInGiven) }, null);
            startEntry('ended');
            entry.putAll(letInAsItWas(letIn));
            return null;
        }
        Map<String, Object> position = positions.get(KvellMay.idOf(positionGiven));
        String user = KvellMay.idOf(change.get('user'));
        if (position == null || user == null) return GONE;
        List<Object> times = new List<Object>();
        for (Map<String, Object> holder : takeOutHolders(position, new Set<String>{ user })) {
            times.add(asItWas(holder, new List<String>{ 'From', 'To' }));
        }
        if (times.isEmpty()) return GONE;
        startEntry('ended');
        entry.put('Position', KvellMay.idOf(positionGiven));
        entry.put('User', user);
        entry.put('Times', times);
        return null;
    }

    private String removePerson() {
        String user = KvellMay.idOf(change.get('user'));
        String person = personOf(user);
        if (!saysYes(new Map<String, Object>{ 'do' => 'remove', 'user' => user })) {
            if (!KvellMay.isSuper(me)) return NOT_ALLOWED;
            return person == null ? GONE : LAST_SUPER_ADMIN;
        }
        Set<String> signIns = signInsOf(person);
        Boolean mightHaveBeen = mightHaveBeenSuper(person);
        for (Map<String, Object> theirs : entriesOf(person)) {
            theirs.put('Super', false);
            theirs.put('Removed', true);
        }
        startEntry('removed');
        entry.put('User', user);
        takeAway(signIns);
        closeRequests(signIns, NAMING_SOMEONE, null);
        warnWhenOneIsLeft(mightHaveBeen);
        return null;
    }

    /** Takes someone's name out: only someone removed by every sign-in they have, whose name isn't out already. One known again since, by a new sign-in that wasn't let in, can be taken out again. */
    private String eraseName() {
        if (!saysYes(act('erase'))) return NOT_ALLOWED;
        String user = KvellMay.idOf(change.get('user'));
        String person = removedPerson(user);
        if (person == null) return GONE;
        Set<String> knownNow = new Set<String>();
        for (Map<String, Object> one : KvellMay.records(now.get('known'))) knownNow.add(KvellMay.idOf(one.get('Id')));
        knownNow.remove(null);
        List<Map<String, Object>> theirs = entriesOf(person);
        Boolean isOut = true;
        for (Map<String, Object> signIn : theirs) {
            if (!isTrue(signIn.get('Removed'))) return GONE;
            if (!isTrue(signIn.get('Erased')) || knownNow.contains(KvellMay.idOf(signIn.get('Id')))) isOut = false;
        }
        if (isOut) return 'already';
        for (Map<String, Object> signIn : theirs) signIn.put('Erased', true);
        startEntry('erasedName');
        entry.put('User', user);
        entry.put('Person', person); // so an older copy that doesn't have this sign-in yet still knows whose name it was
        return null;
    }

    private static Boolean isTrue(Object value) {
        return value instanceof Boolean && (Boolean) value;
    }

    private String stepDown() {
        if (!saysYes(act('stepDown'))) return KvellMay.isSuper(me) ? LAST_SUPER_ADMIN : NOT_ALLOWED;
        String person = personOf(asker);
        Boolean mightHaveBeen = mightHaveBeenSuper(person);
        for (Map<String, Object> mine : entriesOf(person)) mine.put('Super', false);
        startEntry('steppedDown');
        // What they hold and are let in to stays theirs.
        closeRequests(signInsOf(person), NAMING_SOMEONE, 'super');
        warnWhenOneIsLeft(mightHaveBeen);
        return null;
    }

    private String addPosition() {
        if (!saysYes(act('runAccess'))) return NOT_ALLOWED;
        String part = KvellMay.idOf(change.get('part'));
        if (!parts.containsKey(part)) return GONE;
        String title = KvellMay.idOf(change.get('title'));
        // Only these four are nothing: String.isBlank takes other characters for nothing too. length() counts UTF-16 units.
        if (title == null || title.length() > LONGEST_TITLE || Pattern.matches('[ \\t\\n\\r]*', title)) return UNREADABLE;
        // Whether it names someone is the door's to say, who has the names and how they are looked for (KvellErase.namesSomeone).
        if (isTrue(now.get('titleNames'))) return 'namesSomeone';
        addTo(center, 'positions', new Map<String, Object>{ 'Id' => newId, 'Part' => part, 'Title' => title, 'Holders' => new List<Object>() });
        startEntry('addedPosition');
        entry.put('Position', newId);
        entry.put('Part', part);
        entry.put('Title', title);
        return null;
    }

    /**
     * Gives and takes nothing. `now.toSee`, the door's to say, is the newest place that waits: what came since isn't seen by saying so of what was there before.
     * `now.aboutYou` is the door's too: some of it is about whoever asks, and there is another super admin, whom none of it is about, to see it.
     */
    private String seen() {
        if (!saysYes(act('runAccess'))) return NOT_ALLOWED;
        Object newest = now.get('toSee');
        Object to = change.get('to');
        if (!(newest instanceof Integer) || !(to instanceof Integer) || (Integer) newest != (Integer) to) return GONE;
        if (isTrue(now.get('aboutYou'))) return 'aboutYou';
        startEntry('seen');
        return null;
    }

    // ---------- the question ----------

    private static Map<String, Object> act(String what) {
        return new Map<String, Object>{ 'do' => what };
    }

    /** The question's answer for whoever asks, on the records as they were given: 'no', 'yes' or 'alone'. */
    private String may(Map<String, Object> action) {
        if (question == null) question = new KvellMay(center, asker, (String) now.get('day'));
        return question.answerTo(action);
    }

    private Boolean saysYes(Map<String, Object> action) {
        return may(action).equals('yes');
    }

    private Boolean mayAsk(Map<String, Object> request) {
        if (wants(request, 'super')) return saysYes(act('askSuper'));
        for (Object part : partsOf(request)) {
            if (!saysYes(new Map<String, Object>{ 'do' => 'ask', 'part' => part })) return false;
        }
        return true;
    }

    /** One no is a no; one 'alone' makes the whole decision alone. */
    private String decision(Map<String, Object> request, String forPerson) {
        Map<String, Object> action = new Map<String, Object>{ 'do' => 'decideSuper', 'askedBy' => request.get('AskedBy'), 'forPerson' => forPerson };
        if (wants(request, 'super')) return may(action);
        action.put('do', 'decide');
        String all = 'yes';
        for (Object part : partsOf(request)) {
            action.put('part', part);
            String answer = may(action);
            if (answer.equals('no')) return answer;
            if (answer.equals('alone')) all = answer;
        }
        return all;
    }

    /** The parts a request is about: each must be answered yes. */
    private List<Object> partsOf(Map<String, Object> request) {
        if (wants(request, 'hold')) return new List<Object>{ positionOf(request).get('Part') };
        List<Object> about = new List<Object>{ request.get('Part') };
        if (wants(request, 'place')) about.add(request.get('Under'));
        return about;
    }

    /** The person a decision is for: whoever it gives something to. */
    private String personFor(Map<String, Object> request, String user, Boolean isNew) {
        if (user == null) {
            return moveOpensToAsker(request) ? personOf(asker) : personOf(KvellMay.idOf(request.get('AskedBy')));
        }
        if (!isNew) return personHere(user);
        return request.get('SameAs') == null ? newId : personHere(KvellMay.idOf(request.get('SameAs')));
    }

    /** Whether moving a part under another would open it to whoever asks, by any sign-in of theirs, now or later. */
    private Boolean moveOpensToAsker(Map<String, Object> request) {
        Set<String> gained = KvellMay.chainOf(parts, KvellMay.idOf(request.get('Under')));
        if (gained == null) return false;
        Set<String> own = KvellMay.chainOf(parts, KvellMay.idOf(request.get('Part')));
        if (own != null) gained.removeAll(own);
        if (standsAt == null) standsAt = partsStoodAt(signInsOf(personOf(asker)));
        for (String part : gained) if (standsAt.contains(part)) return true;
        return false;
    }

    private Set<String> partsStoodAt(Set<String> signIns) {
        Set<String> found = new Set<String>();
        for (Map<String, Object> position : entries('positions')) {
            for (Map<String, Object> holder : KvellMay.records(position.get('Holders'))) {
                if (signIns.contains(KvellMay.idOf(holder.get('User'))) && hasNotEnded(holder)) found.add(KvellMay.idOf(position.get('Part')));
            }
        }
        for (Map<String, Object> letIn : entries('letIns')) {
            if (signIns.contains(KvellMay.idOf(letIn.get('User'))) && hasNotEnded(letIn)) found.add(KvellMay.idOf(letIn.get('Part')));
        }
        return found;
    }

    // ---------- a request's other checks, read the same way when it is made and when it is decided ----------

    private static Boolean wants(Map<String, Object> request, String what) {
        return what.equals(KvellMay.idOf(request.get('Want')));
    }

    private Map<String, Object> positionOf(Map<String, Object> request) {
        return positions.get(KvellMay.idOf(request.get('Position')));
    }

    /** It is for a position, and that one doesn't count. */
    private Boolean namesNoPosition(Map<String, Object> request) {
        return wants(request, 'hold') && positionOf(request) == null;
    }

    private Boolean goesUnderItself(Map<String, Object> request) {
        if (!wants(request, 'place')) return false;
        Set<String> chain = KvellMay.chainOf(parts, KvellMay.idOf(request.get('Under')));
        return chain != null && chain.contains(KvellMay.idOf(request.get('Part')));
    }

    /** Whoever it is for can sign in, and is a user, someone removed or new; and only someone new is said to be the same as anyone. */
    private Boolean isForSomeoneKnown(Map<String, Object> request) {
        if (wants(request, 'place')) return true;
        String user = KvellMay.idOf(request.get('User'));
        if (known == null) known = KvellMay.heldOnce(KvellMay.records(now.get('known')));
        if (!known.containsKey(user)) return false;
        Boolean isUser = isInUsers(user);
        if (isUser && personHere(user) == null) return false;
        Object sameAs = request.get('SameAs');
        return sameAs == null || (!isUser && personHere(KvellMay.idOf(sameAs)) != null);
    }

    private Boolean hasRightDates(Map<String, Object> request) {
        if (!wants(request, 'hold') && !wants(request, 'letIn')) return true;
        Integer first = KvellMay.dayNumber(request.get('From'));
        if (first == null) return false;
        if (request.get('To') == null) return true;
        Integer last = KvellMay.dayNumber(request.get('To'));
        return last != null && last >= first && last >= today;
    }

    /** What is asked for is so already. */
    private Boolean isAlreadySo(Map<String, Object> request) {
        String user = KvellMay.idOf(request.get('User'));
        if (wants(request, 'super')) return KvellMay.isSuper(users.get(user));
        String part = KvellMay.idOf(request.get('Part'));
        // Both parts of a move are ids here: the question said yes to each.
        if (wants(request, 'place')) return KvellMay.idOf(request.get('Under')).equals(KvellMay.idOf(parts.get(part).get('Under')));
        Boolean isHold = wants(request, 'hold');
        List<Map<String, Object>> given = isHold ? KvellMay.records(positionOf(request).get('Holders')) : entries('letIns');
        for (Map<String, Object> held : given) {
            if (!isHold && !part.equals(KvellMay.idOf(held.get('Part')))) continue;
            if (user.equals(KvellMay.idOf(held.get('User'))) && meets(held, request)) return true;
        }
        return false;
    }

    /** A request like it is waiting; a field one doesn't have is as good as null. */
    private Boolean isWaiting(Map<String, Object> request) {
        for (Map<String, Object> other : entries('requests')) {
            Boolean same = true;
            for (String field : SAME_REQUEST) {
                Object theirs = other.get(field);
                String mine = KvellMay.idOf(request.get(field));
                if (mine == null ? theirs != null : !mine.equals(KvellMay.idOf(theirs))) same = false;
            }
            if (same) return true;
        }
        return false;
    }

    /** As many wait as may, of whoever asks or of everyone. */
    private Boolean tooManyWait() {
        Integer all = 0;
        Integer mine = 0;
        for (Map<String, Object> waiting : entries('requests')) {
            all++;
            if (asker.equals(KvellMay.idOf(waiting.get('AskedBy')))) mine++;
        }
        return mine >= MOST_BY_ONE || all >= (KvellMay.isSuper(me) ? MOST_FOR_SUPERS : MOST_IN_ALL);
    }

    /** The decision says who someone new is, as the request does. Leaving it out isn't saying null. */
    private Boolean saysBack(Map<String, Object> request) {
        if (!change.containsKey('sameAs')) return false;
        Object said = change.get('sameAs');
        String asked = KvellMay.idOf(request.get('SameAs'));
        return asked == null ? said == null : asked.equals(KvellMay.idOf(said));
    }

    /** A holder or a let-in whose time hasn't ended, whatever its first day. */
    private Boolean hasNotEnded(Map<String, Object> held) {
        if (held.get('To') == null) return true;
        Integer last = KvellMay.dayNumber(held.get('To'));
        return last != null && last >= today;
    }

    /** Its time hasn't ended, and shares a day with the time asked for. One whose first day can't be read might. */
    private Boolean meets(Map<String, Object> held, Map<String, Object> request) {
        return hasNotEnded(held) && !endsBefore(held, request) && !endsBefore(request, held);
    }

    private static Boolean endsBefore(Map<String, Object> one, Map<String, Object> other) {
        Integer last = KvellMay.dayNumber(one.get('To'));
        Integer first = KvellMay.dayNumber(other.get('From'));
        return last != null && first != null && last < first;
    }

    // ---------- people ----------

    /** The person of a user who counts; null for anyone else. */
    private String personOf(String user) {
        Map<String, Object> counted = users.get(user);
        return counted == null ? null : KvellMay.idOf(counted.get('Person'));
    }

    /** The person of someone plainly removed, whose sign-in is there exactly once; null for anyone else. */
    private String removedPerson(String user) {
        Map<String, Object> held = everyone.get(user);
        if (held == null) return null;
        Object removed = held.get('Removed');
        return removed instanceof Boolean && (Boolean) removed ? KvellMay.idOf(held.get('Person')) : null;
    }

    /** The person of a user who counts or of someone removed, so nobody is added as a second person for want of a way to say it. */
    private String personHere(String user) {
        String person = personOf(user);
        return person == null ? removedPerson(user) : person;
    }

    /** Whether any entry in `users` has this id, whether they count or not. */
    private Boolean isInUsers(String user) {
        return listed.contains(user);
    }

    /** Every entry in `users` with this person, whether it counts or not. */
    private List<Map<String, Object>> entriesOf(String person) {
        List<Map<String, Object>> found = new List<Map<String, Object>>();
        for (Map<String, Object> held : entries('users')) {
            if (person.equals(KvellMay.idOf(held.get('Person')))) found.add(held);
        }
        return found;
    }

    /** The ids of those entries. */
    private Set<String> signInsOf(String person) {
        Set<String> found = new Set<String>();
        for (Map<String, Object> held : entriesOf(person)) {
            String id = KvellMay.idOf(held.get('Id'));
            if (id != null) found.add(id);
        }
        return found;
    }

    private Boolean mightHaveBeenSuper(String person) {
        for (Map<String, Object> held : entriesOf(person)) {
            if (KvellMay.mightBeSuper(held)) return true;
        }
        return false;
    }

    /** Warns when someone who was a super admin, or might have been, went and the super admins left are one person. */
    private void warnWhenOneIsLeft(Boolean mightHaveBeen) {
        Set<String> left = new Set<String>();
        for (Map<String, Object> counted : KvellMay.counting(entries('users')).values()) {
            if (KvellMay.isSuper(counted)) left.add(KvellMay.idOf(counted.get('Person')));
        }
        if (mightHaveBeen && left.size() == 1) warn = 'oneSuperAdmin';
    }

    // ---------- changing the copy, and saying what went ----------

    private void startEntry(String what) {
        entry = new Map<String, Object>{ 'At' => now.get('at'), 'By' => asker, 'What' => what };
    }

    private void closeRequest(Map<String, Object> request, String what) {
        takeOut(center, 'requests', new Set<String>{ 'Id' }, new Set<String>{ KvellMay.idOf(request.get('Id')) }, null);
        startEntry(what);
        entry.putAll(asKept(request));
    }

    /** Gives what an approved request asked for. */
    private void give(Map<String, Object> request, String want, String user) {
        if (want.equals('super')) {
            // Found again: they may have been added just now.
            KvellMay.heldOnce(entries('users')).get(user).put('Super', true);
        } else if (want.equals('place')) {
            parts.get(KvellMay.idOf(request.get('Part'))).put('Under', request.get('Under'));
        } else {
            // `To` is null when there is no last day.
            Map<String, Object> given = new Map<String, Object>{ 'User' => user, 'From' => request.get('From'), 'To' => request.get('To') };
            if (want.equals('hold')) {
                addTo(positionOf(request), 'Holders', given);
            } else {
                given.put('Id', newId);
                given.put('Part', request.get('Part'));
                addTo(center, 'letIns', given);
            }
        }
    }

    /** Takes away all these sign-ins hold and are let in to, and says so in the entry. */
    private void takeAway(Set<String> signIns) {
        List<Object> holders = new List<Object>();
        for (Map<String, Object> position : entries('positions')) {
            for (Map<String, Object> holder : takeOutHolders(position, signIns)) {
                Map<String, Object> went = asItWas(holder, new List<String>{ 'User', 'From', 'To' });
                if (position.containsKey('Id')) went.put('Position', position.get('Id'));
                holders.add(went);
            }
        }
        List<Object> letIns = new List<Object>();
        for (Map<String, Object> letIn : takeOut(center, 'letIns', new Set<String>{ 'User' }, signIns, null)) letIns.add(letInAsItWas(letIn));
        if (!holders.isEmpty()) entry.put('Holders', holders);
        if (!letIns.isEmpty()) entry.put('LetIns', letIns);
    }

    /** Takes out the requests with any of these sign-ins in any of these fields, only those with this `Want` when one is given, and says so in the entry. */
    private void closeRequests(Set<String> signIns, Set<String> fields, String want) {
        List<Object> closed = new List<Object>();
        for (Map<String, Object> request : takeOut(center, 'requests', fields, signIns, want)) closed.add(asKept(request));
        if (!closed.isEmpty()) entry.put('Requests', closed);
    }

    private static List<Map<String, Object>> takeOutHolders(Map<String, Object> position, Set<String> signIns) {
        return takeOut(position, 'Holders', new Set<String>{ 'User' }, signIns, null);
    }

    /**
     * Takes out of the list `owner` has by this name every entry with one of these ids in one of these fields, and
     * answers them. What isn't a record stays in its place, and a list with nothing to take out is left as it is, there or not.
     */
    public static List<Map<String, Object>> takeOut(Map<String, Object> owner, String name, Set<String> fields, Set<String> ids, String want) {
        List<Map<String, Object>> taken = new List<Map<String, Object>>();
        if (!(owner.get(name) instanceof List<Object>)) return taken;
        List<Object> left = new List<Object>();
        for (Object one : (List<Object>) owner.get(name)) {
            if (one instanceof Map<String, Object> && isNamed((Map<String, Object>) one, fields, ids, want)) taken.add((Map<String, Object>) one);
            else left.add(one);
        }
        if (!taken.isEmpty()) owner.put(name, left);
        return taken;
    }

    private static Boolean isNamed(Map<String, Object> one, Set<String> fields, Set<String> ids, String want) {
        if (want != null && !wants(one, want)) return false;
        for (String field : fields) {
            if (ids.contains(KvellMay.idOf(one.get(field)))) return true;
        }
        return false;
    }

    /** Puts this last in the list `owner` has by this name, which is empty when it is missing, null or no list. */
    public static void addTo(Map<String, Object> owner, String name, Map<String, Object> one) {
        if (!(owner.get(name) instanceof List<Object>)) owner.put(name, new List<Object>());
        ((List<Object>) owner.get(name)).add(one);
    }

    /** A request's fields as the access record keeps them: all but its `Id`, those not given left out. */
    public static Map<String, Object> asKept(Map<String, Object> request) {
        Map<String, Object> kept = new Map<String, Object>();
        for (String field : REQUEST_FIELDS) {
            if (request.get(field) != null) kept.put(field, request.get(field));
        }
        return kept;
    }

    /** These fields as they were: one it never had is left out, and a null stays. */
    public static Map<String, Object> asItWas(Map<String, Object> one, List<String> fields) {
        Map<String, Object> was = new Map<String, Object>();
        for (String field : fields) {
            if (one.containsKey(field)) was.put(field, one.get(field));
        }
        return was;
    }

    public static Map<String, Object> letInAsItWas(Map<String, Object> letIn) {
        Map<String, Object> was = asItWas(letIn, new List<String>{ 'User', 'Part', 'From', 'To' });
        if (letIn.containsKey('Id')) was.put('LetIn', letIn.get('Id'));
        return was;
    }

    // ---------- reading the copy ----------

    private List<Map<String, Object>> entries(String name) {
        return KvellMay.records(center.get(name));
    }

    private Map<String, Map<String, Object>> heldOnceIn(String name) {
        return KvellMay.heldOnce(entries(name));
    }

    /** The same lists and records, made new all the way down. A list a door made for one kind of thing comes out able to hold any. */
    private static Object copyOf(Object value) {
        if (value instanceof List<Object>) {
            List<Object> items = new List<Object>();
            for (Object item : (List<Object>) value) items.add(copyOf(item));
            return items;
        }
        if (value instanceof Map<String, Object>) {
            Map<String, Object> source = (Map<String, Object>) value;
            Map<String, Object> fields = new Map<String, Object>();
            for (String name : source.keySet()) fields.put(name, copyOf(source.get(name)));
            return fields;
        }
        return value;
    }
}
