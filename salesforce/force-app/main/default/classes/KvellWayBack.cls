/**
 * The way back in, on Salesforce (docs/engineering/access-move.md, "The way back in"), for a center moved over to People and access
 * where no super admin can sign in, or whose access records are lost. Whoever runs the Salesforce account runs one of the two in the Developer
 * Console, and there is no other way to either: no screen, no call, not the connector. It holds to this:
 * - nobody uses it outside a test yet: the move's one flag (KvellMove.mayMove) is asked before anything else;
 * - then whoever runs it must run the account, looked up at that moment. Holding Kvell Admin or being a super admin is not enough;
 * - it names one super admin, only while none can sign in, and does nothing else: it opens no location and removes nobody.
 *   So it can't be used twice: whoever it named can sign in;
 * - what it did is an entry in the access record, with who ran it, and every super admin is shown it until one says they have seen it.
 *
 * It throws in words when it does nothing, which the Developer Console shows, and says what it did in the log there.
 */
public without sharing class KvellWayBack {
    /** Why nothing was done. */
    public class RefusedException extends Exception {}

    private static final String NOTHING = ' Nothing was changed.';
    @TestVisible
    private static final String NOT_YET = 'The way back in can\'t be used yet.' + NOTHING;
    @TestVisible
    private static final String NOT_THE_RUNNER = 'Only someone who runs this Salesforce account can do this: they need both Modify All Data and Manage Users.' + NOTHING;
    @TestVisible
    private static final String NOT_MOVED = 'This center isn\'t moved over to People and access, so there is nobody to name.' + NOTHING;
    @TestVisible
    private static final String BUSY = 'Someone is changing access right now. Please try again in a moment.' + NOTHING;
    @TestVisible
    private static final String UNREADABLE = 'Who has access can\'t be read. Run KvellWayBack.putBack(\'username\'); instead.' + NOTHING;
    @TestVisible
    private static final String READABLE = 'Who has access can be read, so there is nothing to put back.' + NOTHING;
    @TestVisible
    private static final String NO_COPY = 'There is no copy of who has access that can be read. Whoever builds Kvell has to help.' + NOTHING;
    @TestVisible
    private static final String NO_SUCH_ACCOUNT = 'No Salesforce account has that username.' + NOTHING;
    @TestVisible
    private static final String CANT_SIGN_IN = ' can\'t sign in to Kvell. Their Salesforce account must be active and not frozen, with the Kvell Admin permission set.' + NOTHING;
    @TestVisible
    private static final String UNCLEAR = ' is in People and access in a way Kvell can\'t read, so they can\'t be named. Name someone else.' + NOTHING;

    /** True only while putBack() has the records put back, so that KvellAccessStore does it for nobody else. */
    private static Boolean puttingBack = false;

    /**
     * Makes this person a super admin, when every super admin there is can't sign in: their account is turned off or frozen, or no longer has
     * Kvell Admin. One who has gone but still has an account is turned off in Salesforce first, on purpose.
     */
    public static void nameSuperAdmin(String username) {
        mustBeTheRunner();
        Map<String, Object> center;
        try {
            center = KvellAccessStore.lock();
        } catch (KvellAccessStore.BusyException e) {
            throw new RefusedException(BUSY);
        } catch (KvellAccessStore.UnreadableException e) {
            center = null;
        }
        if (!canBeRead(center)) throw new RefusedException(UNREADABLE);
        Set<String> known = KvellAccessNow.known();
        Set<Id> still = whoCanSignIn(center, known);
        if (!still.isEmpty()) {
            List<String> names = new List<String>();
            for (User one : KvellAccessNow.named(still)) names.add(one.Name);
            throw new RefusedException(String.join(names, ', ') + (names.size() == 1 ? ' is a super admin and' : ' are super admins and')
                + ' can still sign in. If they have gone, turn their account off or freeze it in Salesforce first.' + NOTHING);
        }
        User person = accountOf(username, known);
        name(center, person);
        try {
            KvellAccessStore.save(center);
        } catch (KvellAccessStore.BusyException e) {
            throw new RefusedException(BUSY);
        }
        System.debug(LoggingLevel.INFO, person.Name + ' is a super admin now. Every super admin is told in People and access.');
    }

    /**
     * Puts the copy of the access records back, only when the records are missing or can't be read. When no super admin in them can sign in
     * then, it makes this person one, as above. Titles and names of parts erased since the copy was made stay out. A copy that isn't at the newest entry comes back with everyone removed and nothing given
     * to anyone, so it opens nothing: this person is the super admin, and everyone else is asked for again.
     */
    public static void putBack(String username) {
        mustBeTheRunner();
        Map<String, Object> found;
        try {
            found = KvellAccessStore.lockToPutBack();
        } catch (KvellAccessStore.BusyException e) {
            throw new RefusedException(BUSY);
        }
        if (canBeRead((Map<String, Object>) found.get('records'))) throw new RefusedException(READABLE);
        Map<String, Object> center = (Map<String, Object>) found.get('copy');
        if (!canBeRead(center)) throw new RefusedException(NO_COPY);
        Set<String> known = KvellAccessNow.known();
        User person = accountOf(username, known); // asked for whether or not they are needed, so nothing is half done

        Boolean isBehind = (Boolean) found.get('behind');
        Map<String, Object> entry = new Map<String, Object>{ 'At' => KvellAccessNow.at(), 'By' => UserInfo.getUserId(), 'What' => 'putBack', 'Account' => 'salesforce' };
        if (isBehind) {
            entry.put('Behind', true);
            openNothing(center);
        }
        KvellAccessStore.takeOutWhatWasErased(center, isBehind);
        KvellMayChange.addTo(center, 'record', entry);
        Boolean isNamed = whoCanSignIn(center, known).isEmpty();
        if (isNamed) name(center, person);
        puttingBack = true;
        try {
            KvellAccessStore.putBack(center, (List<Object>) center.get('record'));
        } catch (KvellAccessStore.BusyException e) {
            throw new RefusedException(BUSY);
        } finally {
            puttingBack = false;
        }
        KvellAccessShares.matchEverything();
        System.debug(LoggingLevel.INFO, (isBehind ? 'The copy was behind, so everyone in it was put back as removed. Ask for each of them again in People and access. ' : 'Who has access is put back as it was. ')
            + (isNamed ? person.Name + ' is a super admin now.' : 'Someone who is a super admin can sign in, so ' + person.Name + ' wasn\'t made one.'));
    }

    /** For KvellAccessStore.putBack alone: whether it is putBack() that asks, while the way back in can be used at all. */
    public static Boolean isPuttingBack() {
        return puttingBack && KvellMove.mayMove();
    }

    private static void mustBeTheRunner() {
        if (!KvellMove.mayMove()) throw new RefusedException(NOT_YET);
        if (!KvellMove.runsTheAccount(UserInfo.getUserId())) throw new RefusedException(NOT_THE_RUNNER);
        if (!KvellAccessStore.movedOverByNow() && !KvellAccessStore.hasCopy()) throw new RefusedException(NOT_MOVED);
    }

    /** Whether anyone could be answered anything but a no from these: they are records, on a day, with lists where lists should be. */
    private static Boolean canBeRead(Map<String, Object> center) {
        return center != null && KvellAccessNow.day(center) != null && KvellMayChange.hasItsLists(center);
    }

    /** The super admins in these records who can sign in. */
    private static Set<Id> whoCanSignIn(Map<String, Object> center, Set<String> known) {
        Set<String> found = new Set<String>();
        Map<String, Map<String, Object>> counting = KvellMay.counting(KvellMay.records(center.get('users')));
        for (String id : counting.keySet()) if (known.contains(id) && KvellMay.isSuper(counting.get(id))) found.add(id);
        return KvellAccessNow.accounts(found);
    }

    /** The account with this username, which must be able to sign in to Kvell. */
    private static User accountOf(String username, Set<String> known) {
        List<User> found = String.isBlank(username) ? new List<User>() : [SELECT Id, Name FROM User WHERE Username = :username.trim() WITH SYSTEM_MODE];
        if (found.isEmpty()) throw new RefusedException(NO_SUCH_ACCOUNT);
        if (!known.contains((String) found[0].Id)) throw new RefusedException(found[0].Name + CANT_SIGN_IN);
        return found[0];
    }

    /** Makes them a super admin in these records, with its entry. */
    private static void name(Map<String, Object> center, User person) {
        Map<String, Object> named = KvellMayChange.nameSuper(center, (String) person.Id, new Map<String, Object>{
            'at' => KvellAccessNow.at(), 'id' => KvellAccessNow.newId(center), 'account' => 'salesforce', 'by' => UserInfo.getUserId()
        });
        if (named.get('ok') != true) throw new RefusedException(person.Name + UNCLEAR);
    }

    /** Everyone in a copy that is behind as removed, with nothing held, let in to or asked for, and a part for each location without one. */
    private static void openNothing(Map<String, Object> center) {
        for (Map<String, Object> user : KvellMay.records(center.get('users'))) {
            user.put('Super', false);
            user.put('Removed', true);
        }
        for (Map<String, Object> position : KvellMay.records(center.get('positions'))) position.put('Holders', new List<Object>());
        center.put('letIns', new List<Object>());
        center.put('requests', new List<Object>());
        Set<String> parts = new Set<String>();
        for (Map<String, Object> part : KvellMay.records(center.get('parts'))) parts.add(KvellMay.idOf(part.get('Id')));
        for (String location : KvellAccessNow.departmentNames().keySet()) {
            if (!parts.contains(location)) KvellMayChange.addTo(center, 'parts', new Map<String, Object>{ 'Id' => location, 'Under' => null });
        }
    }
}
