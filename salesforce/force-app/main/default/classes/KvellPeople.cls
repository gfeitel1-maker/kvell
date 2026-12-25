/**
 * People and access, for its screen (docs/engineering/access-salesforce.md, "The calls"): what someone may see of who has
 * access, one change to it, and finishing in Salesforce what a removal left. It answers as docs/engineering/access-door.md
 * says, as core/door/memoryDoor.js does, and holds to this:
 * - who may is the access question's to say (KvellMay), of the records as they are now, with those turned off as removed; what a
 *   change does is KvellMayChange's. Kvell Admin gives this class to every Kvell admin, so nothing here answers before it has asked;
 * - a change is made under the access lock, taken before anything else is read. All of it is saved, or none: any refusal puts
 *   everything back, and the job that takes Salesforce's permission sets is asked for last;
 * - in a center not moved over, which every center is yet, each call is refused and does nothing.
 * The page of the move (KvellMove) shows some of the same things, and asks here for them once it has asked who asks.
 *
 * page, older, findToErase and finish throw a refusal, as every read does; change answers one, as every change does.
 */
public with sharing class KvellPeople {
    @TestVisible
    private static final String NOT_SET_UP = 'People and access isn\'t set up here.';
    @TestVisible
    private static final String NOT_IN_CHARGE = 'You can\'t change who has access. Please ask whoever is in charge.';
    /** Why a change to access isn't saved, in words ("Nothing was saved." follows). `unknownPerson` is Salesforce's own: the other doors ask for a sign-in. */
    @TestVisible
    private static final Map<String, String> WHY = new Map<String, String>{
        'notAUser' => KvellLocations.NONE_TO_OPEN,
        'notAllowed' => 'You can\'t make that change.',
        'gone' => 'That isn\'t there any more. Please reload the page.',
        'unknownPerson' => 'That person can\'t be given access. They need the Kvell Admin permission set in Salesforce first.',
        'badDates' => 'Please check the dates.',
        'already' => 'They already have that, or someone has already asked for it.',
        'tooMany' => 'Too many requests are waiting already. Some have to be decided or withdrawn first.',
        'loop' => 'A department can\'t go under itself.',
        'whichPerson' => 'Please say whether this is someone new or another sign-in of someone here.',
        'lastSuperAdmin' => 'Kvell needs at least one super admin. Make someone else a super admin first.',
        'namesSomeone' => 'A title is what the position is called, not who holds it.',
        'aboutYou' => 'Some of this is about you, so another super admin has to say they have seen it. If the other super admins have left, remove them first.',
        'unreadable' => 'That didn\'t go through. Please reload the page and try again.',
        'shown' => 'Something changed since you opened this. Please look at it again.',
        'oneSuperAdmin' => 'This leaves one super admin, who will decide alone.'
    };
    /** `already`, of a name to take out. */
    private static final String NAME_IS_OUT = 'Their name was taken out already.';
    /** The most characters a change may have: a yes says back everyone a move would open a part to, some 21 characters each. */
    @TestVisible
    private static final Integer LONGEST_CHANGE = 100000;

    /** The access records as they are now, for one call that reads: who is turned off, the day, and whoever is signed in asked about. */
    private class Asked {
        public final String me = UserInfo.getUserId();
        public Map<String, Object> center; // as stored
        public Map<String, Object> handed; // those turned off as removed
        public Set<String> known;
        public Set<String> off;
        public String day;

        /** Refused for a center not moved over, and for anyone who isn't a user who counts. */
        public Asked() {
            if (!KvellAccessStore.movedOver()) throw KvellAnswers.refusal(NOT_SET_UP);
            center = KvellAccessStore.read();
            known = KvellAccessNow.known();
            off = KvellAccessNow.off(center, known);
            handed = KvellAccessNow.handedOver(center, off);
            day = KvellAccessNow.day(center);
            if (center == null || !KvellMay.counting(KvellMay.records(handed.get('users'))).containsKey(me)) throw KvellAnswers.refusal(KvellLocations.NONE_TO_OPEN);
        }

        public Boolean isInCharge() {
            return KvellMay.may(handed, me, new Map<String, Object>{ 'do' => 'runAccess' }, day).equals('yes');
        }

        public void mustBeInCharge() {
            if (!isInCharge()) throw KvellAnswers.refusal(NOT_IN_CHARGE);
        }
    }

    // ---------- the page ----------

    /**
     * What whoever is signed in may see of who has access: { ok, me, day, zone, parts, users, positions, letIns, requests, record, people,
     * pointOut, toSee, salesforce } for a super admin, and { ok, me, day, zone, parts, positions, requests, openers, people }, of the parts they may ask
     * for, for someone in charge of any. Everyone else is refused. `record` is the newest entries, 500 at most: `salesforce` says how many
     * there are and where these start (`entries`, `from`; ask older() for those before), who sees past Kvell there (`seesAll`,
     * `seenPast`), what is left there of each removed sign-in (`left`), and when its shares were last all right (`sharesAt`),
     * and what the center's move left to do there (`moveLeft`).
     */
    @AuraEnabled
    public static Map<String, Object> page() {
        Asked asked = new Asked();
        return asked.isInCharge() ? everything(asked) : whatTheyMayAskFor(asked);
    }

    /** A super admin alone: the entries of the access record just before this place (or the newest, for null), 500 at most, as { ok, from, record }; `from` is null when none is left. */
    @AuraEnabled
    public static Map<String, Object> older(Integer before) {
        new Asked().mustBeInCharge();
        Map<String, Object> found = KvellAccessStore.entriesBefore(before);
        found.put('ok', true);
        return found;
    }

    /**
     * A super admin alone: whether anyone at all has this whole name, and the id and name of the one who has it, or of the one with
     * this ID number too, for an erasure in a department they may not open (KvellEraseElsewhere.find).
     */
    @AuraEnabled
    public static Map<String, Object> findToErase(String name, String idNumber) {
        new Asked();
        try {
            return KvellEraseElsewhere.find(name, idNumber);
        } catch (KvellDoor.RefusalException e) {
            throw KvellAnswers.refusal(e.getMessage());
        }
    }

    private static Map<String, Object> everything(Asked asked) {
        Map<String, Object> center = asked.center;
        Map<String, Object> entries = KvellAccessStore.entriesBefore(null);
        Map<String, String> departments = KvellAccessNow.departmentNames();
        Set<String> nameless = nameless(center, asked.known);
        return new Map<String, Object>{
            'ok' => true, 'me' => asked.me, 'day' => asked.day, 'zone' => asked.center.get('zone'),
            'parts' => named(listIn(center, 'parts'), departments),
            'users' => listIn(center, 'users'),
            'positions' => listIn(center, 'positions'),
            'letIns' => listIn(center, 'letIns'),
            'requests' => shownRequests(asked),
            'record' => entries.get('record'),
            'people' => people(center, asked.known),
            'pointOut' => KvellAccessStore.madeAlone(),
            'toSee' => KvellAccessStore.toSee(),
            'salesforce' => new Map<String, Object>{
                'entries' => KvellAccessStore.entries(),
                'from' => entries.get('from'),
                'seesAll' => KvellAccessInSalesforce.seesAll(nameless),
                'seenPast' => seenPast(departments, nameless),
                'left' => KvellAccessInSalesforce.left(KvellAccessNow.accounts(KvellAccessNow.removed(center))),
                'sharesAt' => KvellAccessNow.written(KvellAccessStore.sharesAt()),
                'moveLeft' => KvellMove.left()
            }
        };
    }

    /** Only the parts they may ask for, without saying what is above one when that isn't theirs, the positions there, what they asked for themselves, who opens each, and the people. */
    private static Map<String, Object> whatTheyMayAskFor(Asked asked) {
        Set<String> theirs = KvellMay.asksFor(asked.handed, asked.me, asked.day);
        if (theirs.isEmpty()) throw KvellAnswers.refusal(NOT_IN_CHARGE);
        Map<String, Object> center = asked.center;
        List<Object> parts = new List<Object>();
        for (Object one : named(listIn(center, 'parts'), KvellAccessNow.departmentNames())) {
            if (!(one instanceof Map<String, Object>)) continue;
            Map<String, Object> part = (Map<String, Object>) one;
            if (!theirs.contains(KvellMay.idOf(part.get('Id')))) continue;
            if (!theirs.contains(KvellMay.idOf(part.get('Under')))) part.remove('Under');
            parts.add(part);
        }
        List<Object> positions = new List<Object>();
        for (Map<String, Object> position : KvellMay.records(center.get('positions'))) {
            if (theirs.contains(KvellMay.idOf(position.get('Part')))) positions.add(position);
        }
        KvellAccessShows shows = new KvellAccessShows(center, asked.day);
        List<Object> requests = new List<Object>();
        for (Map<String, Object> request : KvellMay.records(center.get('requests'))) {
            if (asked.me.equals(KvellMay.idOf(request.get('AskedBy'))) && isAbout(request, shows, theirs)) requests.add(request);
        }
        return new Map<String, Object>{
            'ok' => true, 'me' => asked.me, 'day' => asked.day, 'zone' => asked.center.get('zone'), 'parts' => parts, 'positions' => positions, 'requests' => requests,
            'openers' => openers(asked.handed, parts, asked.day), 'people' => people(center, asked.known)
        };
    }

    /**
     * Who opens each of these parts that day, each once, and which way: { part, people: [{ id, how }] }, `how` being `inCharge` of it, by a
     * position `above` it, or `letIn` by hand, the first that is so, and in that order. The question's to say each time (KvellMay.whoOpens),
     * asked of the records whole, then without the let-ins, and then with every part apart. `handed` has those turned off as removed. The check
     * after a move asks it too (KvellMove).
     */
    public static List<Object> openers(Map<String, Object> handed, List<Object> parts, String day) {
        Set<String> asked = new Set<String>();
        for (Object part : parts) asked.add(KvellMay.idOf(((Map<String, Object>) part).get('Id')));
        Map<String, Object> held = handed.clone();
        held.put('letIns', new List<Object>());
        List<Object> alone = new List<Object>();
        for (Map<String, Object> one : KvellMay.records(handed.get('parts'))) {
            Map<String, Object> part = one.clone();
            part.put('Under', null);
            alone.add(part);
        }
        Map<String, Object> apart = held.clone();
        apart.put('parts', alone);
        Map<String, Set<String>> all = KvellMay.whoOpens(handed, asked, day);
        Map<String, Set<String>> byPosition = KvellMay.whoOpens(held, asked, day);
        Map<String, Set<String>> inCharge = KvellMay.whoOpens(apart, asked, day);
        List<String> users = new List<String>(); // whoOpens answers in no order; these are in the records'
        for (Map<String, Object> user : KvellMay.records(handed.get('users'))) users.add(KvellMay.idOf(user.get('Id')));
        List<Object> found = new List<Object>();
        for (Object one : parts) {
            String part = KvellMay.idOf(((Map<String, Object>) one).get('Id'));
            List<Object> people = new List<Object>();
            List<Object> above = new List<Object>();
            List<Object> letIn = new List<Object>();
            for (String id : users) {
                if (!all.get(part).contains(id)) continue;
                if (inCharge.get(part).contains(id)) people.add(new Map<String, Object>{ 'id' => id, 'how' => 'inCharge' });
                else if (byPosition.get(part).contains(id)) above.add(new Map<String, Object>{ 'id' => id, 'how' => 'above' });
                else letIn.add(new Map<String, Object>{ 'id' => id, 'how' => 'letIn' });
            }
            people.addAll(above);
            people.addAll(letIn);
            found.add(new Map<String, Object>{ 'part' => part, 'people' => people });
        }
        return found;
    }

    /** Whether every part a request is for is one of these; one to be a super admin is for none. */
    private static Boolean isAbout(Map<String, Object> request, KvellAccessShows shows, Set<String> parts) {
        String want = KvellMay.idOf(request.get('Want'));
        if ('super'.equals(want)) return true;
        if (!parts.contains(KvellMay.idOf(shows.partOf(request)))) return false;
        return !'place'.equals(want) || parts.contains(KvellMay.idOf(request.get('Under')));
    }

    /** Every waiting request, with what this super admin's yes to it would be (`may`) and what it shows (`shows`). */
    private static List<Object> shownRequests(Asked asked) {
        List<Object> waiting = listIn(asked.center, 'requests');
        if (waiting.isEmpty()) return waiting;
        List<String> decisions = KvellMayChange.decisions(asked.handed, asked.me, momentAt(asked.center, asked.day, asked.known));
        KvellAccessShows shows = new KvellAccessShows(asked.center, asked.day);
        Set<String> removed = new Set<String>();
        for (Map<String, Object> request : KvellMay.records(waiting)) removed.addAll(shows.signInsRemoved(request));
        List<Map<String, Object>> removals = KvellAccessStore.removalsOf(removed);
        List<Object> found = new List<Object>();
        for (Integer i = 0; i < waiting.size(); i++) {
            if (!(waiting[i] instanceof Map<String, Object>)) {
                found.add(waiting[i]);
                continue;
            }
            Map<String, Object> request = (Map<String, Object>) waiting[i];
            Map<String, Object> one = request.clone();
            one.put('may', decisions[i]);
            one.put('shows', shows.of(request, removals));
            found.add(one);
        }
        return found;
    }

    /** One of the records' lists as it is stored; empty when it is missing or isn't one. */
    private static List<Object> listIn(Map<String, Object> center, String name) {
        return center.get(name) instanceof List<Object> ? (List<Object>) center.get(name) : new List<Object>();
    }

    /** Each part with its name: a department's is its location's, and any other's its own, null when it has none. */
    private static List<Object> named(List<Object> parts, Map<String, String> departments) {
        List<Object> found = new List<Object>();
        for (Object one : parts) {
            if (!(one instanceof Map<String, Object>)) {
                found.add(one);
                continue;
            }
            Map<String, Object> part = ((Map<String, Object>) one).clone();
            String id = KvellMay.idOf(part.get('Id'));
            part.put('Name', id != null && departments.containsKey(id) ? departments.get(id) : part.get('Name'));
            found.add(part);
        }
        return found;
    }

    /**
     * Everyone who holds Kvell Admin or is in `users`, once each, { id, name, standing }: `removed`, `unclear` (an entry that doesn't count
     * for another reason), `off` (turned off in Salesforce), `new` (not in `users`) or `user`. An id that is no account's has no name.
     * Two or more of one name each have `email` too, and nobody else has: their username instead where two of those share the email.
     * Someone removed whose name was taken out has `erased` true and `removedAt`, when they last were removed, by any of their sign-ins
     * (null when the record doesn't say); and no name nor email, unless they can sign in again.
     */
    private static List<Object> people(Map<String, Object> center, Set<String> known) {
        List<Map<String, Object>> users = KvellMay.records(center.get('users'));
        Map<String, Map<String, Object>> counting = KvellMay.counting(users);
        Map<String, Map<String, Object>> once = KvellMay.heldOnce(users);
        Map<String, String> names = new Map<String, String>();
        List<String> ids = new List<String>();
        Map<String, List<User>> byName = new Map<String, List<User>>();
        Map<String, String> erased = erasedIn(center);
        Map<String, Object> removedAt = lastRemovals(users, new Set<String>(erased.values()));
        for (User person : KvellAccessNow.everyone(center)) {
            if (erased.containsKey((String) person.Id) && !known.contains((String) person.Id)) continue; // listed below, with no name, where its place says nothing
            ids.add((String) person.Id);
            names.put((String) person.Id, person.Name);
            if (!byName.containsKey(person.Name)) byName.put(person.Name, new List<User>());
            byName.get(person.Name).add(person);
        }
        Map<String, String> emails = new Map<String, String>();
        for (List<User> sameName : byName.values()) {
            if (sameName.size() < 2) continue;
            Set<String> different = new Set<String>();
            for (User person : sameName) different.add(person.Email);
            for (User person : sameName) emails.put((String) person.Id, different.size() == sameName.size() ? person.Email : person.Username);
        }
        Set<String> listed = new Set<String>();
        for (Map<String, Object> user : users) {
            String id = KvellMay.idOf(user.get('Id'));
            if (id == null || !listed.add(id)) continue;
            if (!names.containsKey(id)) ids.add(id);
        }
        List<Object> found = new List<Object>();
        for (String id : ids) {
            Object removed = once.containsKey(id) ? once.get(id).get('Removed') : null;
            Boolean isRemoved = removed instanceof Boolean && (Boolean) removed && KvellMay.idOf(once.get(id).get('Person')) != null;
            String standing = isRemoved ? 'removed'
                : listed.contains(id) && !counting.containsKey(id) ? 'unclear'
                : !known.contains(id) ? 'off'
                : listed.contains(id) ? 'user' : 'new';
            Map<String, Object> one = new Map<String, Object>{ 'id' => id, 'name' => names.get(id), 'standing' => standing };
            if (emails.containsKey(id)) one.put('email', emails.get(id));
            if (erased.containsKey(id)) {
                one.put('erased', true);
                one.put('removedAt', removedAt.get(erased.get(id)));
            }
            found.add(one);
        }
        return found;
    }

    /** The person of each sign-in that is removed with their name taken out, by the sign-in's id. */
    private static Map<String, String> erasedIn(Map<String, Object> center) {
        Map<String, String> found = new Map<String, String>();
        Map<String, Map<String, Object>> once = KvellMay.heldOnce(KvellMay.records(center.get('users')));
        for (String id : once.keySet()) {
            Map<String, Object> user = once.get(id);
            String person = KvellMay.idOf(user.get('Person'));
            if (id != null && person != null && isTrue(user.get('Removed')) && isTrue(user.get('Erased'))) found.put(id, person);
        }
        return found;
    }

    /** The sign-ins whose names were taken out, but for those among `known`, who can sign in again. */
    public static Set<String> nameless(Map<String, Object> center, Set<String> known) {
        Set<String> found = erasedIn(center).keySet().clone();
        found.removeAll(known);
        return found;
    }

    /** When each of these people was last removed, by whichever of their sign-ins, by person; one the access record says nothing of isn't there. */
    private static Map<String, Object> lastRemovals(List<Map<String, Object>> users, Set<String> people) {
        Map<String, Object> found = new Map<String, Object>();
        if (people.isEmpty()) return found;
        Map<String, Set<String>> peopleOf = new Map<String, Set<String>>(); // by sign-in: one id may be in two people's entries
        for (Map<String, Object> user : users) {
            String id = KvellMay.idOf(user.get('Id'));
            String person = KvellMay.idOf(user.get('Person'));
            if (id == null || person == null || !people.contains(person)) continue;
            if (!peopleOf.containsKey(id)) peopleOf.put(id, new Set<String>());
            peopleOf.get(id).add(person);
        }
        for (Map<String, Object> entry : KvellAccessStore.removalsOf(peopleOf.keySet())) {
            Set<String> whose = peopleOf.get(KvellMay.idOf(entry.get('User')));
            if (whose == null) continue; // text a query finds that isn't that very id
            for (String person : whose) found.put(person, entry.get('At'));
        }
        return found;
    }

    private static Boolean isTrue(Object value) {
        return value instanceof Boolean && (Boolean) value;
    }

    /**
     * Who Salesforce shows a department that Kvell refuses them, as the daily look last found (KvellAccessJob), with names:
     * { at, day, people, most: [{ id, name, count, first: [names] }] }; null when nothing has been found yet, or it can't be read.
     * Those in `nameless`, whose names were taken out, have none.
     */
    public static Map<String, Object> seenPast(Map<String, String> departments, Set<String> nameless) {
        String text = KvellAccessStore.seenPast();
        if (String.isBlank(text)) return null;
        try {
            Map<String, Object> last = (Map<String, Object>) JSON.deserializeUntyped(text);
            List<Map<String, Object>> most = KvellMay.records(last.get('Most'));
            Set<String> ids = new Set<String>();
            for (Map<String, Object> one : most) ids.add((String) one.get('User'));
            Map<Id, User> people = new Map<Id, User>(KvellAccessNow.named(KvellAccessNow.accounts(ids)));
            List<Object> found = new List<Object>();
            for (Map<String, Object> one : most) {
                List<Object> first = new List<Object>();
                for (Object id : (List<Object>) one.get('First')) if (departments.containsKey((String) id)) first.add(departments.get((String) id));
                String user = (String) one.get('User');
                found.add(new Map<String, Object>{ 'id' => user, 'name' => nameless.contains(user) ? null : people.get((Id) user)?.Name, 'count' => one.get('Count'), 'first' => first });
            }
            return new Map<String, Object>{ 'at' => last.get('At'), 'day' => last.get('Day'), 'people' => last.get('People'), 'most' => found };
        } catch (Exception e) {
            return null; // the next look writes it anew
        }
    }

    // ---------- a change ----------

    /**
     * One change to access, as JSON (docs/engineering/access-changes.md), with `shows` and `sure` as access-door.md says: { ok: true,
     * alone, id }, or { ok: false, kind, message }, with `why` when the records or the change are why. A removal is two saves: this
     * one is the whole refusal, and it asks for the second (KvellAccessSets) last.
     */
    @AuraEnabled
    public static Map<String, Object> change(String change) {
        if (!KvellAccessStore.movedOver()) return KvellAnswers.refused(NOT_SET_UP);
        Savepoint asItWas = Database.setSavepoint();
        try {
            Map<String, Object> answer = changed(changeIn(change));
            if (answer.get('ok') != true) Database.rollback(asItWas);
            return answer;
        } catch (KvellAccessStore.BusyException e) {
            Database.rollback(asItWas);
            return KvellAnswers.refused(KvellAccessStore.BUSY);
        } catch (Exception e) {
            Database.rollback(asItWas);
            if (e instanceof DmlException && KvellAccessStore.isTaken((DmlException) e)) return KvellAnswers.refused(KvellAccessStore.BUSY);
            Map<String, Object> problem = KvellAnswers.problem('A change to access', e, 'Something went wrong, and nothing was saved.');
            problem.remove('code'); // as KvellDoor.apply: the code ends the message
            return problem;
        } finally {
            KvellAccessStore.letGo();
        }
    }

    /**
     * Whether any of these entries named this super admin or was done by them, by any sign-in of theirs, while there is another whom none of them is
     * about: they may not put away the word of it themselves. When every super admin is one they are about, any of them may, or nobody ever could.
     * One whose account is turned off or frozen for now is still another.
     */
    private static Boolean isAbout(Map<String, Object> center, String me, List<Map<String, Object>> entries) {
        Set<String> named = new Set<String>();
        for (Map<String, Object> entry : entries) {
            named.add(KvellMay.idOf(entry.get('User')));
            named.add(KvellMay.idOf(entry.get('By')));
        }
        named.remove(null);
        List<Map<String, Object>> users = KvellMay.records(center.get('users'));
        Set<String> about = new Set<String>(); // by person
        for (Map<String, Object> user : users) if (named.contains(KvellMay.idOf(user.get('Id')))) about.add(KvellMay.idOf(user.get('Person')));
        Map<String, Map<String, Object>> counting = KvellMay.counting(users);
        if (!KvellMay.isSuper(counting.get(me)) || !about.contains(KvellMay.idOf(counting.get(me).get('Person')))) return false;
        for (Map<String, Object> user : counting.values()) if (KvellMay.isSuper(user) && !about.contains(KvellMay.idOf(user.get('Person')))) return true;
        return false;
    }

    /**
     * The change made and saved, or why not: whatever it answers but ok, the caller puts everything back. The lock comes before anything
     * is read; whatever takes longer with a longer change comes before the lock (changeIn), since anyone with Kvell Admin gets this far.
     */
    private static Map<String, Object> changed(Map<String, Object> change) {
        Map<String, Object> center;
        try {
            center = KvellAccessStore.lock();
        } catch (KvellAccessStore.UnreadableException e) {
            center = null; // said below, but to someone turned off
        }
        String me = UserInfo.getUserId();
        Set<String> known = KvellAccessNow.known();
        if (!known.contains(me)) return notSaved('refused', 'notAUser');
        if (center == null || change == null) return notSaved('refused', 'unreadable');

        String what = KvellMay.idOf(change.get('do'));
        String day = KvellAccessNow.day(center);
        Map<String, Object> now = momentAt(center, day, known);
        Object shown = shownNow(center, change, day); // before the change is made on these very records
        Object users = center.get('users');
        if ('seen'.equals(what)) {
            Map<Integer, Map<String, Object>> waiting = KvellAccessStore.waitingToBeSeen();
            for (Integer place : waiting.keySet()) if (now.get('toSee') == null || place > (Integer) now.get('toSee')) now.put('toSee', place);
            now.put('aboutYou', isAbout(center, me, waiting.values())); // of the records as stored
        }
        if ('addPosition'.equals(what)) now.put('titleNames', KvellErase.namesSomeone(KvellMay.idOf(change.get('title')), namesOf(people(center, known))));
        center = KvellAccessNow.handedOver(center, KvellAccessNow.off(center, known), 'remove'.equals(what) || 'eraseName'.equals(what) ? KvellMay.idOf(change.get('user')) : null);
        Set<String> departments = departmentsIn(center);
        Map<String, Set<String>> before = KvellMay.whoOpens(center, departments, day);

        Map<String, Object> done = KvellMayChange.changeGiven(center, me, change, now);
        if (done.get('ok') != true) {
            Map<String, Object> no = notSaved('refused', (String) done.get('why'));
            if ('eraseName'.equals(what) && 'already'.equals(done.get('why'))) no.put('message', NAME_IS_OUT + ' Nothing was saved.');
            return no;
        }
        if ('decide'.equals(what) && change.get('yes') == true && !isSame(change.get('shows'), shown)) return notSaved('changed', 'shown');
        Object sure = change.get('sure');
        if (done.get('warn') != null && !(sure instanceof Boolean && (Boolean) sure)) return notSaved('warn', (String) done.get('warn'));

        center = (Map<String, Object>) done.get('center');
        Map<String, Set<String>> after = KvellMay.whoOpens(center, departments, day);
        Set<String> differing = new Set<String>();
        for (String part : departments) if (!before.get(part).equals(after.get(part))) differing.add(part);
        before = null;
        after = null;
        KvellAccessNow.putBack(center, users);
        Map<String, Object> entry = (Map<String, Object>) ((List<Object>) center.get('record'))[0];
        Boolean isRemoval = 'remove'.equals(what);
        String person = KvellMay.idOf(entry.get('User'));
        Boolean isOfAll = isRemoval || 'eraseName'.equals(what); // about every sign-in of theirs
        Set<String> signIns = isOfAll ? KvellAccessNow.signInsOf(center, person) : new Set<String>();
        if (person != null) signIns.add(person);
        Set<Id> accounts = KvellAccessNow.accounts(signIns);
        String id = isMade(center, (String) now.get('id')) ? (String) now.get('id') : null;
        try {
            KvellAccessStore.save(center);
        } catch (KvellAccessStore.UnreadableException e) {
            return notSaved('refused', 'unreadable'); // too long to be kept whole
        }
        center = null; // large, and so is what follows: the shares are matched on a fresh read
        done.remove('center');

        if (isRemoval) KvellAccessDepartments.takeFrom(accounts); // before the shares, so no owner's row is left either
        KvellAccessShares.match(KvellAccessNow.departments(differing), accounts);
        if (isOfAll) KvellAccessSets.take(accounts); // of a name taken out, any given again since: they would show the name
        return new Map<String, Object>{ 'ok' => true, 'alone' => done.get('alone'), 'id' => id };
    }

    /** The names of these, as people() gives them. */
    private static Set<String> namesOf(List<Object> people) {
        Set<String> found = new Set<String>();
        for (Object one : people) found.add((String) ((Map<String, Object>) one).get('name'));
        found.remove(null);
        return found;
    }

    private static Map<String, Object> notSaved(String kind, String why) {
        Map<String, Object> answer = KvellAnswers.answer(kind, KvellPeople.WHY.get(why) + ' Nothing was saved.');
        answer.put('why', why);
        return answer;
    }

    /** What KvellMayChange is told of the moment: the day, the time, a new id, and everyone who can sign in. */
    private static Map<String, Object> momentAt(Map<String, Object> center, String day, Set<String> known) {
        List<Object> people = new List<Object>();
        for (String id : known) people.add(new Map<String, Object>{ 'Id' => id });
        return new Map<String, Object>{ 'day' => day, 'at' => KvellAccessNow.at(), 'id' => KvellAccessNow.newId(center), 'known' => people };
    }

    /** What the request a yes is for shows just now; null for any other change, or a request that isn't there. */
    private static Map<String, Object> shownNow(Map<String, Object> center, Map<String, Object> change, String day) {
        if (!'decide'.equals(KvellMay.idOf(change.get('do'))) || change.get('yes') != true) return null;
        Map<String, Object> request = KvellMay.heldOnce(KvellMay.records(center.get('requests'))).get(KvellMay.idOf(change.get('request')));
        if (request == null) return null;
        KvellAccessShows shows = new KvellAccessShows(center, day);
        return shows.of(request, KvellAccessStore.removalsOf(shows.signInsRemoved(request)));
    }

    /** The parts that are written as a location's, whether it is there or not. */
    private static Set<String> departmentsIn(Map<String, Object> center) {
        Set<String> parts = new Set<String>();
        for (Map<String, Object> part : KvellMay.records(center.get('parts'))) {
            if (KvellMay.idOf(part.get('Id')) != null) parts.add(KvellMay.idOf(part.get('Id')));
        }
        Set<String> found = new Set<String>();
        for (Id department : KvellAccessNow.departments(parts)) found.add((String) department);
        return found;
    }

    /** Whether the change made something with this id: a request, a let-in or a position. */
    private static Boolean isMade(Map<String, Object> center, String id) {
        for (String name : new List<String>{ 'requests', 'letIns', 'positions' }) {
            for (Map<String, Object> one : KvellMay.records(center.get(name))) if (id.equals(KvellMay.idOf(one.get('Id')))) return true;
        }
        return false;
    }

    /**
     * The change in this text, with an account's id, or a location's, of 15 characters written as its 18; any other text stays as it
     * came. Null when it is no JSON object, is too long, or holds half a character: 'unreadable', once whoever sent it is known.
     */
    private static Map<String, Object> changeIn(String text) {
        if (text != null && text.length() > LONGEST_CHANGE) return null;
        Object held;
        try {
            held = JSON.deserializeUntyped(text);
        } catch (Exception e) {
            return null;
        }
        if (!(held instanceof Map<String, Object>) || holdsHalfText(held)) return null;
        Map<String, Object> change = (Map<String, Object>) held;
        for (String field : new List<String>{ 'user', 'sameAs', 'part', 'under' }) {
            if (!(change.get(field) instanceof String) || ((String) change.get(field)).length() != 15) continue;
            Id id = KvellAccessNow.idIn((String) change.get(field));
            SObjectType kind = field == 'user' || field == 'sameAs' ? User.SObjectType : Kvell_Center__c.SObjectType;
            if (id != null && id.getSObjectType() == kind) change.put(field, (String) id);
        }
        return change;
    }

    /** Whether any text in this, a field's name too, holds half a character or U+FFFD, which not every keeper keeps alike. */
    public static Boolean holdsHalfText(Object value) {
        if (value instanceof String) return isHalf((String) value);
        if (value instanceof List<Object>) {
            for (Object one : (List<Object>) value) if (holdsHalfText(one)) return true;
        } else if (value instanceof Map<String, Object>) {
            Map<String, Object> fields = (Map<String, Object>) value;
            for (String name : fields.keySet()) if (isHalf(name) || holdsHalfText(fields.get(name))) return true;
        }
        return false;
    }

    private static Boolean isHalf(String text) {
        if (text.isAsciiPrintable()) return false;
        for (Integer i = 0; i < text.length(); i++) {
            Integer unit = text.charAt(i);
            if (unit == 65533) return true;
            if (unit < 55296 || unit > 57343) continue; // no half: 55296 to 56319 are first halves, 56320 to 57343 second ones
            if (unit > 56319 || i + 1 == text.length()) return true;
            Integer following = text.charAt(i + 1);
            if (following < 56320 || following > 57343) return true;
            i++;
        }
        return false;
    }

    /** The same JSON, whatever order the fields come in: capitals count, and a missing field isn't one that is null. */
    private static Boolean isSame(Object a, Object b) {
        if (a == null || b == null) return a == null && b == null;
        if (a instanceof Map<String, Object> && b instanceof Map<String, Object>) {
            Map<String, Object> one = (Map<String, Object>) a;
            Map<String, Object> other = (Map<String, Object>) b;
            if (one.size() != other.size()) return false;
            for (String name : one.keySet()) if (!other.containsKey(name) || !isSame(one.get(name), other.get(name))) return false;
            return true;
        }
        if (a instanceof List<Object> && b instanceof List<Object>) {
            List<Object> one = (List<Object>) a;
            List<Object> other = (List<Object>) b;
            if (one.size() != other.size()) return false;
            for (Integer i = 0; i < one.size(); i++) if (!isSame(one[i], other[i])) return false;
            return true;
        }
        if (isHeld(a) || isHeld(b) || (a instanceof String) != (b instanceof String)) return false;
        return String.valueOf(a).equals(String.valueOf(b));
    }

    private static Boolean isHeld(Object value) {
        return value instanceof List<Object> || value instanceof Map<String, Object>;
    }

    // ---------- what is left in Salesforce ----------

    /**
     * A super admin alone: tries again what a removal, a night, or the center's move, left undone in Salesforce. Every department's shares are matched, as
     * a job; and when `user` is someone removed, any department they still own goes to the queue, and Kvell's own permission sets
     * are taken from that person's removed sign-ins, as another: nobody else's, since someone else may be on their way back. Answers { ok: true }: the
     * page, read again, says what is left.
     */
    @AuraEnabled
    public static Map<String, Object> finish(String user) {
        Asked asked = new Asked();
        asked.mustBeInCharge();
        Id account = KvellAccessNow.idIn(user);
        Set<String> theirs = KvellAccessNow.signInsOf(asked.center, account == null ? user : (String) account);
        theirs.retainAll(KvellAccessNow.removed(asked.center));
        Set<Id> removed = KvellAccessNow.accounts(theirs);
        if (!removed.isEmpty()) KvellAccessDepartments.takeFrom(removed);
        if (!KvellMove.goOn()) KvellAccessShares.matchEverything(); // the last thing the move's own steps do
        KvellAccessSets.take(removed);
        return new Map<String, Object>{ 'ok' => true };
    }
}
