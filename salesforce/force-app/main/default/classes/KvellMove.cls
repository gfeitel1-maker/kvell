/**
 * Moving a center over to People and access, on Salesforce (docs/engineering/access-move.md, "The switch"): opened from the
 * Developer Console by whoever runs the Salesforce account, answered on a page only they see, and done by jobs after their one yes.
 * It alone reads and saves Kvell_Move__c, the one record that says how far the move is, but for the copy of the access records in it, which is KvellAccessStore's. It holds to this:
 * - nobody opens a move outside a test yet (`movesInTest`), so every call here refuses, and no load says anything of a move;
 * - each call asks first whether whoever is signed in opened the move and still runs the account, looked up as it is asked;
 * - every change is made under this record's lock, which comes before the access lock and any other;
 * - the center is moved over by one save (switchOver), all of it or none. Everything before it changes nothing, and every step
 *   after it (KvellMoveStep, KvellMoveTidy) can be stopped anywhere and done again.
 *
 * Without sharing, in system mode, since no permission set names the record; KvellMayMove works out the move, and KvellMoveFacts what from.
 */
public without sharing class KvellMove {
    /** Why open() or takeOver() did nothing: Salesforce's Developer Console shows its words. */
    public class RefusedException extends Exception {}

    /** Only so that a support code can be kept of a difference nobody can explain. */
    private class UnexplainedException extends Exception {}

    private static final String KEY = 'center';
    /** In the history line each location gains, so that its Undo is known (KvellDoor.undo). */
    public static final String GROUP_ID = 'move';
    @TestVisible
    private static final String LINE = 'Who can open this is in People and access now';
    public static final String NOT_UNDONE = 'Moving to People and access can\'t be undone. Nothing was undone.';
    /** What changing who opens a location, adding one or removing one is told while the center is being moved. */
    public static final String BEING_MOVED = 'Access is being moved just now. Please try again in a few minutes. Nothing was saved.';
    /** How long the page is there, once opened and again once moved, and how long a yes holds those three back. */
    private static final Integer DAYS = 14;
    private static final Integer HOLD_MINUTES = 30;
    /** The most characters a change may have. Its answers are kept shorter than they are sent (KvellMoveFacts.answersText). */
    private static final Integer LONGEST_CHANGE = 525000;

    @TestVisible
    private static final String NOT_YET = 'A center can\'t be moved over yet. Nothing was changed.';
    @TestVisible
    private static final String NOT_THE_RUNNER = 'Only someone who runs this Salesforce account can move the center: they need both Modify All Data and Manage Users. Nothing was changed.';
    @TestVisible
    private static final String NOT_BY_HAND = 'Only Kvell itself changes how far the move is. Nothing was saved.';
    /** Why a change isn't made, in words; what wasn't done follows, where they don't say it. */
    @TestVisible
    private static final Map<String, String> WHY = new Map<String, String>{
        'notYours' => 'There\'s no move here for you to look at.',
        'unreadable' => 'That didn\'t go through. Please reload the page and try again.',
        'moved' => 'This center is moved over already.',
        'notMoved' => 'This center isn\'t moved over yet.',
        'holding' => 'It\'s being moved now.',
        'notHere' => 'People are added in Salesforce, by giving them Kvell Admin.',
        'notReady' => 'Getting Salesforce ready. Please try again in a few minutes.',
        'tooLarge' => 'This center has too many people and locations for Kvell to move, so nothing was moved.',
        'queueHasPeople' => 'Someone is in the Kvell Departments queue in Salesforce. Take them out first.',
        'shown' => 'Something changed since you read this. Please look at it again.',
        'unanswered' => 'Something still needs your answer.',
        'unexplained' => 'Kvell can\'t explain a difference, so nothing was moved.',
        'notKept' => 'Kvell couldn\'t keep who has access, so nothing was moved.',
        'ranOut' => 'Kvell ran out of time, so nothing was moved. Please press yes again.'
    };
    private static final Set<String> BEFORE_IT = new Set<String>{ 'answer', 'look', 'add', 'yes' };
    private static final Set<String> AFTER_IT = new Set<String>{ 'goOn', 'sayLooked' };
    /** The answers that are words someone typed: left out once the center is moved. */
    private static final Set<String> TYPED = new Set<String>{ 'Name', 'Titles' };
    private static final List<SObjectField> BODIES = new List<SObjectField>{ Kvell_Move__c.Body_1__c, Kvell_Move__c.Body_2__c, Kvell_Move__c.Body_3__c, Kvell_Move__c.Body_4__c };

    /** Lets a test, and nothing else, open a move: it is private, so only test code can set it, and it counts only while a test runs. */
    @TestVisible
    private static Boolean movesInTest = false;
    /** Lets a test past the trigger, to make this record as it likes; it counts only while a test runs. */
    @TestVisible
    private static Boolean pastInTest = false;
    /** The jobs asked for, in place of starting them, so a test can do each in turn; none are started while it is a list and a test runs. */
    @TestVisible
    private static List<String> askedInTest;
    /** Whether a job is said to be running, in place of asking Salesforce; it counts only while a test runs. */
    @TestVisible
    private static Boolean runningInTest;
    /** Whether Salesforce is said to have ended the job that tried a move, in place of asking it; it counts only while a test runs. */
    @TestVisible
    private static Boolean endedInTest;
    @TestVisible
    private static Boolean busyInTest = false;
    /** Has the switch fail once all of it is saved, so a test can see that none of it is kept. */
    @TestVisible
    private static Boolean failInTest = false;
    /** True only while this class saves the record, so its trigger lets that through. */
    private static Boolean saving = false;
    /** True only while switchOver() has the access records made, so that KvellAccessStore makes them for nobody else. */
    @TestVisible
    private static Boolean switching = false;
    /** The move as an erasure holds it, for its draft; null where there is none, or the center is moved over. */
    private static Kvell_Move__c erasing;
    /** How often another class had this one look for a move, a query each, so a test can count them. */
    @TestVisible
    private static Integer lookups = 0;

    // ---------- opening it, from the Developer Console alone ----------

    /**
     * Opens the move for whoever runs this, for 14 days, and has Kvell look at who opens what. Refused while someone else's is open.
     * Run again by the same person it keeps the draft, looks again, and lasts 14 days from then.
     */
    public static void open() {
        openFor(false);
    }

    /** The same, throwing away the draft of whoever has it open. */
    public static void takeOver() {
        openFor(true);
    }

    private static void openFor(Boolean takesOver) {
        if (!mayMove()) throw new RefusedException(NOT_YET);
        String me = UserInfo.getUserId();
        if (!runsTheAccount(me)) throw new RefusedException(NOT_THE_RUNNER);
        Kvell_Move__c row;
        try {
            row = locked();
        } catch (KvellAccessStore.BusyException e) {
            throw new RefusedException(WHY.get('holding') + ' Nothing was changed.');
        }
        if (KvellAccessStore.movedOverByNow()) throw new RefusedException(WHY.get('moved') + ' Nothing was changed.');
        if (row != null && isHeld(row)) throw new RefusedException(WHY.get('holding') + ' Nothing was changed.');
        Datetime now = KvellAccessNow.moment();
        Boolean isOpen = row != null && now < row.Ends_At__c;
        Boolean isMine = isOpen && me.equals(row.Opened_By__c);
        if (isOpen && !isMine && !takesOver) {
            List<User> other = KvellAccessNow.named(KvellAccessNow.accounts(new Set<String>{ row.Opened_By__c }));
            throw new RefusedException((other.isEmpty() ? 'Someone else' : other[0].Name) + ' has a move open already, until ' + row.Ends_At__c.format('MMMM d')
                + '. To throw their draft away and start afresh, run KvellMove.takeOver(); Nothing was changed.');
        }
        Kvell_Move__c opened = new Kvell_Move__c(Id = row?.Id, Opened_By__c = me, Ends_At__c = now.addDays(DAYS));
        if (row == null) opened.Key__c = KEY;
        if (!isMine || takesOver) {
            opened.Answers__c = '{}';
            opened.Draft_Number__c = 0;
            opened.Stopped__c = null;
            opened.Fits__c = null;
            opened.Found_At__c = null;
            opened.Looked_At__c = null;
            opened.Looked_By__c = null;
            putText(opened, null);
        } else if (row.Stage__c == 'holding') {
            opened.Stopped__c = stoppedBy('ranOut', null, holdEnds(row));
        }
        if (isMine && !takesOver && row.Fits__c == 'trying') opened.Fits__c = null; // a new look says it afresh
        look(opened);
        System.debug(LoggingLevel.INFO, 'The move is open until ' + opened.Ends_At__c.format('MMMM d') + '. Open Kvell, then Setup, Your Center, Move to People and access.');
    }

    // ---------- who may see it ----------

    /** The one flag: KvellWayBack asks it too, so nothing of either can be used before the other. */
    public static Boolean mayMove() {
        return Test.isRunningTest() && movesInTest;
    }

    /** For a load: whether it says there is a move for whoever is signed in. One small query where there is none, and no more for anyone else. */
    public static Boolean isShown() {
        lookups++;
        for (Kvell_Move__c row : [SELECT Opened_By__c, Ends_At__c FROM Kvell_Move__c WHERE Key__c = :KEY WITH SYSTEM_MODE]) return isTheirs(row);
        return false;
    }

    /** Whether whoever is signed in opened it, not longer ago than it lasts, and still runs the account. */
    private static Boolean isTheirs(Kvell_Move__c row) {
        return mayMove() && row != null && KvellAccessNow.moment() < row.Ends_At__c && UserInfo.getUserId().equals(row.Opened_By__c) && runsTheAccount(row.Opened_By__c);
    }

    /** Whether this active person holds both Modify All Data and Manage Users, by a profile, a permission set or a group, less what a group mutes. */
    public static Boolean runsTheAccount(String person) {
        Boolean changesAll = false;
        Boolean managesUsers = false;
        Set<Id> groups = new Set<Id>();
        for (PermissionSetAssignment a : [
            SELECT PermissionSetGroupId, PermissionSet.PermissionsModifyAllData, PermissionSet.PermissionsManageUsers FROM PermissionSetAssignment
            WHERE AssigneeId = :person AND Assignee.IsActive = true WITH SYSTEM_MODE
        ]) {
            if (a.PermissionSetGroupId != null) {
                groups.add(a.PermissionSetGroupId);
                continue;
            }
            changesAll = changesAll || a.PermissionSet.PermissionsModifyAllData;
            managesUsers = managesUsers || a.PermissionSet.PermissionsManageUsers;
        }
        if ((!changesAll || !managesUsers) && !groups.isEmpty()) {
            // The set Salesforce keeps for each group: what it gives in all.
            for (PermissionSet whole : [SELECT PermissionsModifyAllData, PermissionsManageUsers FROM PermissionSet WHERE PermissionSetGroupId IN :groups WITH SYSTEM_MODE]) {
                changesAll = changesAll || whole.PermissionsModifyAllData;
                managesUsers = managesUsers || whole.PermissionsManageUsers;
            }
        }
        return changesAll && managesUsers;
    }

    // ---------- the hold ----------

    /**
     * For KvellDoor alone, before it reads or locks anything else, when a change would say who opens a location, add one or remove one:
     * refused while the center is being moved, and by one that waited until it was. One already under way holds this record until it
     * ends, so a yes waits for it. One small query in a center with no move, and none in one known to be moved over.
     */
    public static void refuseWhileMoving() {
        Kvell_Move__c row = waitedFor(BEING_MOVED);
        if (row != null && isHeld(row)) throw new KvellDoor.RefusalException(BEING_MOVED);
    }

    /** The move once nothing else is changing it, held until this save ends; null when there is none. Refused in these words when that takes too long, or the center was moved over meanwhile. */
    private static Kvell_Move__c waitedFor(String refusal) {
        if (KvellAccessStore.movedOver()) return null;
        lookups++;
        List<Kvell_Move__c> rows;
        try {
            if (Test.isRunningTest() && busyInTest) throw new QueryException('Record Currently Unavailable: the record is being modified by another user.');
            rows = [SELECT Id, Stage__c, Since__c, Answers__c, Draft_Number__c FROM Kvell_Move__c WHERE Key__c = :KEY WITH SYSTEM_MODE FOR UPDATE];
        } catch (QueryException e) {
            if (KvellAccessStore.isBusy(e)) throw new KvellDoor.RefusalException(refusal);
            throw e;
        }
        if (rows.isEmpty()) return null;
        if (KvellAccessStore.movedOverByNow()) throw new KvellDoor.RefusalException(refusal);
        return rows[0];
    }

    // ---------- a person erased ----------

    /**
     * For KvellDoor alone, before an erasure reads or locks anything else: holds the move until the erasure is saved, since the names and titles
     * typed in its draft may hold the person's name. An erasure isn't refused during a hold: it changes words in the draft and no answer
     * about anyone. One small query in a center with no move, and none in one moved over, whose typed words are in the access records alone.
     */
    public static void holdForErasing() {
        erasing = null;
        erasing = waitedFor(BEING_MOVED.replace('Nothing was saved.', KvellErase.NOTHING));
    }

    /** The queries takeNamesOut may make, for KvellErase to keep: none in a center with no move. */
    public static Integer queriesToTakeOut() {
        return erasing == null ? 0 : 2;
    }

    /** For KvellErase alone: these names out of the words typed in the draft, one that ran out too. The draft's number goes up, so a page open elsewhere can't send them back. */
    public static void takeNamesOut(KvellAccessStore.TakesOut names) {
        Kvell_Move__c row = erasing;
        erasing = null;
        if (row == null) return;
        KvellAccessStore.takeNamesOutOfCopy(names); // there is one here only when the access records were lost, with every entry
        if (row.Answers__c == null) return;
        Map<String, Object> answers = KvellMoveFacts.answersIn(row.Answers__c);
        Boolean took = tookFrom(answers, 'Name', names);
        for (Map<String, Object> title : KvellMay.records(answers.get('Titles'))) if (tookFrom(title, 'Title', names)) took = true;
        if (!took) return;
        String text = KvellMoveFacts.answersText(answers);
        if (!KvellMoveFacts.canKeep(text.length())) {
            for (String name : TYPED) answers.remove(name); // asked again, where they must be
            text = KvellMoveFacts.answersText(answers);
        }
        save(new Kvell_Move__c(Id = row.Id, Answers__c = text, Draft_Number__c = row.Draft_Number__c + 1));
    }

    private static Boolean tookFrom(Map<String, Object> one, String field, KvellAccessStore.TakesOut names) {
        if (!(one.get(field) instanceof String)) return false;
        String was = (String) one.get(field);
        String now = names.takeOut(was);
        if (now.equals(was)) return false;
        one.put(field, now);
        return true;
    }

    private static Datetime holdEnds(Kvell_Move__c row) {
        return row.Since__c.addMinutes(HOLD_MINUTES);
    }

    /** A yes was said, and its 30 minutes aren't over. */
    private static Boolean isHeld(Kvell_Move__c row) {
        return row.Stage__c == 'holding' && KvellAccessNow.moment() < holdEnds(row);
    }

    // ---------- the page ----------

    /** What the page of the move shows (docs/engineering/access-move.md, "The calls the page makes"), for whoever opened it alone. It saves nothing. */
    @AuraEnabled
    public static Map<String, Object> page() {
        Kvell_Move__c row = kept();
        if (!isTheirs(row)) throw KvellAnswers.refusal(WHY.get('notYours'));
        try {
            settle(row);
            return isMoved(row) ? afterIt(row) : beforeIt(row);
        } catch (Exception e) {
            throw KvellAnswers.refusal((String) KvellAnswers.problem('The page of the move', e, 'Something went wrong.').get('message'));
        }
    }

    private static Map<String, Object> begunWith(Kvell_Move__c row, String zone) {
        return new Map<String, Object>{
            'ok' => true, 'me' => UserInfo.getUserId(), 'stage' => row.Stage__c, 'until' => row.Ends_At__c.format('yyyy-MM-dd', zone == null ? UserInfo.getTimeZone().getID() : zone), 'zone' => zone
        };
    }

    private static Map<String, Object> beforeIt(Kvell_Move__c row) {
        Map<String, Object> salesforce = new Map<String, Object>{ 'queue' => queueNow(row), 'stopped' => whyStopped(row), 'fromFile' => KvellMoveFacts.fromFiles() };
        String text = textOf(row);
        Boolean isRead = row.Stage__c == 'draft' && text != null && row.Fits__c == 'yes';
        Map<String, Object> facts = isRead ? KvellMoveFacts.factsIn(text) : KvellMoveFacts.none();
        Map<String, Object> move = isRead ? KvellMoveFacts.worked(facts, answersOf(row), row.Opened_By__c) : null;
        if (isRead && move.get('Stop') == 'unreadable') throw new UnexplainedException('unreadable');
        Map<String, Object> center = isRead ? (Map<String, Object>) move.get('Center') : new Map<String, Object>();
        Map<String, Object> shown = begunWith(row, (String) center.get('zone'));
        shown.put('salesforce', salesforce);
        if (row.Stage__c != 'draft') return shown;
        List<Object> positions = new List<Object>();
        for (Map<String, Object> one : KvellMay.records(center.get('positions'))) {
            Map<String, Object> position = one.clone();
            position.remove('Holders');
            positions.add(position);
        }
        List<Object> none = new List<Object>();
        shown.putAll(new Map<String, Object>{
            'locations' => facts.get('Locations'), 'people' => facts.get('People'), 'shares' => facts.get('Shares'),
            'answers' => answersOf(row), 'draft' => row.Draft_Number__c.intValue(),
            'ask' => isRead ? move.get('Ask') : none, 'opens' => isRead ? move.get('Opens') : none, 'notOver' => isRead ? move.get('NotOver') : none, 'nobody' => isRead ? move.get('Nobody') : none,
            'center' => new Map<String, Object>{ 'parts' => isRead ? center.get('parts') : none, 'users' => isRead ? center.get('users') : none, 'positions' => positions },
            'lookedAt' => isRead ? KvellAccessNow.written(row.Found_At__c) : null,
            'mark' => isRead ? markOf(row, text, facts, move) : null
        });
        return shown;
    }

    private static String markOf(Kvell_Move__c row, String text, Map<String, Object> facts, Map<String, Object> move) {
        return KvellMoveFacts.mark(text, row.Answers__c, KvellMoveFacts.comparison(facts, (List<Object>) move.get('Opens')));
    }

    /** `ready`, `making`, `failed` or `hasPeople`. */
    private static String queueNow(Kvell_Move__c row) {
        Id queue = KvellAccessDepartments.queueId();
        if (queue == null) return row.Stage__c == 'looking' ? 'making' : 'failed';
        return [SELECT Id FROM GroupMember WHERE GroupId = :queue WITH SYSTEM_MODE LIMIT 1].isEmpty() ? 'ready' : 'hasPeople';
    }

    /** Why the last yes moved nothing, or why none can: { at, why, message }, or null. */
    private static Object whyStopped(Kvell_Move__c row) {
        if (isTooLarge(row)) return new Map<String, Object>{ 'at' => KvellAccessNow.written(row.Found_At__c), 'why' => 'tooLarge', 'message' => WHY.get('tooLarge') };
        return row.Stopped__c == null ? null : JSON.deserializeUntyped(row.Stopped__c);
    }

    /** A move of what was found can't be worked out in one call, or its answers kept: it was tried, and either it took too much or Salesforce stopped it (settle). */
    private static Boolean isTooLarge(Kvell_Move__c row) {
        return row.Stage__c != 'looking' && row.Fits__c == 'no';
    }

    // ---------- the check, once moved over ----------

    private static Map<String, Object> afterIt(Kvell_Move__c row) {
        Map<String, Object> center = KvellAccessStore.read();
        if (center == null) throw new KvellAccessStore.UnreadableException();
        Set<String> known = KvellAccessNow.known();
        Map<String, Object> handed = KvellAccessNow.handedOver(center, KvellAccessNow.off(center, known));
        Map<String, String> departments = KvellAccessNow.departmentNames();
        Set<String> nameless = KvellPeople.nameless(center, known);
        List<Object> said = (List<Object>) JSON.deserializeUntyped(textOf(row)); // [the locations, comparison, the super admins]

        List<Object> opens = opensNow(center, handed, departments.keySet(), said);
        List<Object> supers = new List<Object>();
        for (Map<String, Object> user : KvellMay.counting(KvellMay.records(handed.get('users'))).values()) if (KvellMay.isSuper(user)) supers.add(user.get('Id'));
        Set<String> users = KvellMay.counting(KvellMay.records(center.get('users'))).keySet();
        List<Object> leftOut = new List<Object>();
        if (center.get('leftOut') instanceof List<Object>) {
            for (Object id : (List<Object>) center.get('leftOut')) if (known.contains(KvellMay.idOf(id)) && !users.contains(KvellMay.idOf(id))) leftOut.add(id);
        }
        List<Object> left = left(row);

        Set<String> named = new Set<String>{ row.Looked_By__c };
        Set<String> places = new Set<String>();
        for (Object one : opens) {
            Map<String, Object> open = (Map<String, Object>) one;
            named.add((String) open.get('User'));
            places.add((String) open.get('Location'));
            if (open.get('Entry') != null) named.add(KvellMay.idOf(((Map<String, Object>) open.get('Entry')).get('By')));
        }
        for (Object one : left) {
            Map<String, Object> what = (Map<String, Object>) one;
            if (what.containsKey('User')) named.add((String) what.get('User'));
            if (what.containsKey('Location')) places.add((String) what.get('Location'));
        }
        for (List<Object> ids : new List<List<Object>>{ supers, (List<Object>) said[2], leftOut }) for (Object id : ids) named.add(KvellMay.idOf(id));
        named.remove(null);
        List<Object> locations = new List<Object>();
        for (String id : inOrder(places)) locations.add(new Map<String, Object>{ 'Id' => id, 'Name' => departments.get(id) });

        Map<String, Object> shown = begunWith(row, KvellMay.idOf(center.get('zone')));
        shown.putAll(new Map<String, Object>{
            'locations' => locations, 'people' => peopleNamed(named, nameless),
            'check' => new Map<String, Object>{ 'opens' => opens, 'supers' => new Map<String, Object>{ 'said' => said[2], 'now' => supers }, 'leftOut' => leftOut },
            'salesforce' => new Map<String, Object>{
                'running' => isRunning(AFTER_JOBS), 'left' => left, 'seesAll' => KvellAccessInSalesforce.seesAll(nameless), 'seenPast' => KvellPeople.seenPast(departments, nameless),
                'sharesAt' => KvellAccessNow.written(KvellAccessStore.sharesAt()),
                'looked' => row.Looked_At__c == null ? null : new Map<String, Object>{ 'at' => KvellAccessNow.written(row.Looked_At__c), 'by' => row.Looked_By__c }
            }
        });
        return shown;
    }

    private static List<String> inOrder(Set<String> ids) {
        List<String> found = new List<String>(ids);
        found.sort();
        return found;
    }

    /** { Id, Name, Email } of each, by id; nothing but `Erased` of one whose name was taken out. */
    private static List<Object> peopleNamed(Set<String> ids, Set<String> nameless) {
        Map<String, User> accounts = new Map<String, User>();
        for (User person : KvellAccessNow.named(KvellAccessNow.accounts(ids))) accounts.put((String) person.Id, person);
        List<Object> found = new List<Object>();
        for (String id : inOrder(ids)) {
            Boolean isErased = nameless.contains(id);
            Map<String, Object> one = new Map<String, Object>{ 'Id' => id, 'Name' => isErased ? null : accounts.get(id)?.Name, 'Email' => isErased ? null : accounts.get(id)?.Email };
            if (isErased) one.put('Erased', true);
            found.add(one);
        }
        return found;
    }

    /** Who the yes said would open each location beside who opens it now: { User, Location, After, Now }, with `Entry` where only one is so. */
    private static List<Object> opensNow(Map<String, Object> center, Map<String, Object> handed, Set<String> departments, List<Object> said) {
        List<Object> places = (List<Object>) said[0];
        Set<String> asked = departments.clone();
        for (Object place : places) asked.add((String) place);
        List<Object> parts = new List<Object>();
        List<String> locations = inOrder(asked);
        Map<String, Map<String, String>> saidAt = new Map<String, Map<String, String>>();
        Map<String, Map<String, String>> nowAt = new Map<String, Map<String, String>>();
        for (String id : locations) {
            parts.add(new Map<String, Object>{ 'Id' => id });
            saidAt.put(id, new Map<String, String>());
            nowAt.put(id, new Map<String, String>());
        }
        for (Object one : (List<Object>) said[1]) {
            List<Object> person = (List<Object>) one;
            for (Integer i = 0; i < places.size(); i++) {
                String how = KvellMoveFacts.afterIn(((String) person[2]).substring(i, i + 1));
                if (how != null) saidAt.get((String) places[i]).put((String) person[0], how);
            }
        }
        for (Object one : KvellPeople.openers(handed, parts, KvellAccessNow.day(center))) {
            Map<String, Object> at = (Map<String, Object>) one;
            for (Object person : (List<Object>) at.get('people')) nowAt.get((String) at.get('part')).put((String) ((Map<String, Object>) person).get('id'), (String) ((Map<String, Object>) person).get('how'));
        }
        KvellMoveSince since;
        List<Object> found = new List<Object>();
        for (String location : locations) {
            Set<String> people = saidAt.get(location).keySet().clone();
            people.addAll(nowAt.get(location).keySet());
            for (String user : inOrder(people)) {
                String promised = saidAt.get(location).get(user);
                String now = nowAt.get(location).get(user);
                Map<String, Object> open = new Map<String, Object>{ 'User' => user, 'Location' => location, 'After' => promised, 'Now' => now };
                if (promised == null || now == null) {
                    if (since == null) since = new KvellMoveSince(center);
                    open.put('Entry', since.newestAbout(user, location));
                }
                found.add(open);
            }
        }
        return found;
    }

    // ---------- a change ----------

    /** One change, as JSON (docs/engineering/access-move.md, "changeMove"): { ok: true }, or { ok: false, kind, why, message } with nothing changed. */
    @AuraEnabled
    public static Map<String, Object> change(String change) {
        Savepoint asItWas = Database.setSavepoint();
        try {
            Map<String, Object> answer = changed(change);
            if (answer.get('ok') == true) return answer;
            Database.rollback(asItWas);
            // After everything is put back, so that the support log stays.
            if (answer.get('why') == 'unexplained') return unexplained(answer);
            return answer;
        } catch (KvellAccessStore.BusyException e) {
            Database.rollback(asItWas);
            return refused('refused', 'holding', 'Nothing was saved.');
        } catch (Exception e) {
            Database.rollback(asItWas);
            Map<String, Object> problem = KvellAnswers.problem('A change to the move', e, 'Something went wrong, and nothing was saved.');
            problem.remove('code'); // as KvellDoor.apply: the code ends the message
            return problem;
        }
    }

    /** The first thing that is so of the page's table, in its order, or the change made. */
    private static Map<String, Object> changed(String text) {
        Kvell_Move__c row = locked();
        Map<String, Object> said = read(text);
        String what = said == null ? null : KvellMay.idOf(said.get('do'));
        String nothing = 'yes'.equals(what) ? 'Nothing was moved.' : 'Nothing was saved.';
        if (!isTheirs(row)) return refused('refused', 'notYours', nothing);
        if (what == null || !isShaped(what, said)) return refused('refused', 'unreadable', nothing);
        if (isMoved(row) && BEFORE_IT.contains(what)) return refused('refused', 'moved', nothing);
        if (!isMoved(row) && AFTER_IT.contains(what)) return refused('refused', 'notMoved', nothing);
        settle(row);
        if (row.Stage__c == 'holding') return refused('refused', 'holding', nothing);
        if (what.equals('add')) return refused('refused', 'notHere', nothing);
        if (what.equals('answer')) {
            if (row.Draft_Number__c != (Integer) said.get('draft')) return refused('changed', 'shown', nothing);
            save(new Kvell_Move__c(Id = row.Id, Answers__c = KvellMoveFacts.answersText((Map<String, Object>) said.get('answers')), Draft_Number__c = row.Draft_Number__c + 1, Stage__c = row.Stage__c, Since__c = row.Since__c, Stopped__c = row.Stopped__c, Fits__c = row.Fits__c));
        } else if (what.equals('look')) {
            if (row.Stage__c != 'looking') look(new Kvell_Move__c(Id = row.Id, Stopped__c = row.Stopped__c, Fits__c = row.Fits__c));
        } else if (what.equals('yes')) {
            String why = whyNot(row, (String) said.get('mark'));
            if (why != null) return refused('shown'.equals(why) ? 'changed' : 'refused', why, nothing);
            String asked = newId();
            save(new Kvell_Move__c(Id = row.Id, Stage__c = 'holding', Since__c = KvellAccessNow.moment(), Asked__c = asked, Stopped__c = null));
            start('look', asked);
        } else if (what.equals('goOn')) {
            goOn(row);
        } else {
            save(new Kvell_Move__c(Id = row.Id, Looked_At__c = KvellAccessNow.moment(), Looked_By__c = UserInfo.getUserId()));
        }
        return new Map<String, Object>{ 'ok' => true };
    }

    private static Map<String, Object> refused(String kind, String reason, String nothing) {
        String words = WHY.get(reason);
        Map<String, Object> answer = KvellAnswers.answer(kind, words.containsIgnoreCase('nothing was') ? words : words + ' ' + nothing);
        answer.put('why', reason);
        return answer;
    }

    private static Map<String, Object> unexplained(Map<String, Object> answer) {
        answer.put('kind', 'problem');
        answer.put('message', WHY.get('unexplained') + ' For support: ' + KvellAnswers.supportCode('A move with a difference nobody can explain', new UnexplainedException()) + '.');
        return answer;
    }

    /** The change as a record; null for anything else, one too long, or one with half a character in it, which can't be kept as it is. */
    private static Map<String, Object> read(String text) {
        if (text == null || text.length() > LONGEST_CHANGE) return null;
        try {
            Object held = JSON.deserializeUntyped(text);
            return held instanceof Map<String, Object> && !KvellPeople.holdsHalfText(held) ? (Map<String, Object>) held : null;
        } catch (Exception e) {
            return null; // not JSON
        }
    }

    /** Whether the change holds what it must, and answers KvellMayMove can read, that fit where they are kept. */
    private static Boolean isShaped(String what, Map<String, Object> said) {
        if (what.equals('answer')) {
            if (!(said.get('draft') instanceof Integer) || !(said.get('answers') instanceof Map<String, Object>)) return false;
            Map<String, Object> answers = (Map<String, Object>) said.get('answers');
            if (KvellMoveFacts.worked(KvellMoveFacts.none(), answers, UserInfo.getUserId()).get('Stop') == 'unreadable') return false;
            return KvellMoveFacts.canKeep(KvellMoveFacts.answersText(answers).length());
        }
        if (what.equals('yes')) return said.get('mark') instanceof String;
        return BEFORE_IT.contains(what) || AFTER_IT.contains(what);
    }

    private static Map<String, Object> answersOf(Kvell_Move__c row) {
        return KvellMoveFacts.answersIn(row.Answers__c);
    }

    /** Why a yes to this mark can't be taken; null when it can. The job asks all of it again, of what it finds. */
    private static String whyNot(Kvell_Move__c row, String mark) {
        String text = textOf(row);
        String queue = queueNow(row);
        if (row.Stage__c == 'looking' || (!'ready'.equals(queue) && !'hasPeople'.equals(queue))) return 'notReady';
        if (isTooLarge(row)) return 'tooLarge';
        if (text == null || row.Fits__c != 'yes') return 'notReady'; // no look has finished
        if ('hasPeople'.equals(queue)) return 'queueHasPeople';
        Map<String, Object> facts = KvellMoveFacts.factsIn(text);
        Map<String, Object> move = KvellMoveFacts.worked(facts, answersOf(row), row.Opened_By__c);
        if ('unreadable'.equals((String) move.get('Stop'))) throw new UnexplainedException('unreadable');
        if (!mark.equals(markOf(row, text, facts, move))) return 'shown';
        String why = whyNotMoved(move);
        return why != null ? why : fits((Map<String, Object>) move.get('Center')) ? null : 'notKept';
    }

    private static String whyNotMoved(Map<String, Object> move) {
        if (!((List<Object>) move.get('Ask')).isEmpty()) return 'unanswered';
        return move.get('Stop') == null ? null : 'unexplained';
    }

    /** Whether the access records are short enough for where they are kept. */
    private static Boolean fits(Map<String, Object> center) {
        try {
            KvellAccessStore.cut(JSON.serialize(center));
            return true;
        } catch (KvellAccessStore.UnreadableException e) {
            return false;
        }
    }

    // ---------- the look ----------

    private static String newId() {
        return KvellAccessNow.newId(new Map<String, Object>());
    }

    /** Saves this record as looking, and starts the look, the queue being made first where it isn't there. */
    private static void look(Kvell_Move__c row) {
        row.Stage__c = 'looking';
        row.Since__c = KvellAccessNow.moment();
        row.Asked__c = newId();
        save(row);
        start(KvellAccessDepartments.queueId() == null ? 'queue' : 'look', row.Asked__c);
    }

    /** For the look: whose move it is, while the look or the yes with this id is the last one and still waited for; null otherwise. */
    public static String awaited(String asked) {
        return awaitedOf(kept(), asked);
    }

    private static String awaitedOf(Kvell_Move__c row, String asked) {
        return row != null && asked != null && asked.equals(row.Asked__c) && (row.Stage__c == 'looking' || row.Stage__c == 'holding') ? row.Opened_By__c : null;
    }

    /**
     * For the look as it ends: what it found, read at that moment, null when it didn't finish. A look that only looks keeps it, and tries
     * whether a page can work with it. One for a yes goes on to the switch, in this same save. `isSteady` is whether nothing that can be read at
     * once changed while it asked. One that isn't waited for any more does nothing.
     */
    public static void found(String asked, String text, Datetime readAt, Boolean isSteady) {
        Kvell_Move__c row = locked();
        if (awaitedOf(row, asked) == null) return;
        if (row.Stage__c == 'looking') {
            if (text == null) save(new Kvell_Move__c(Id = row.Id, Stage__c = 'draft', Since__c = KvellAccessNow.moment()));
            else keepFound(row, text, readAt);
            return;
        }
        String why = isHeld(row) && text != null ? switchOver(row, text, isSteady) : 'ranOut';
        if (why == null) {
            startIfItCan('schedule', null);
            return;
        }
        String was = textOf(row);
        String stopped = stoppedBy(why, why == 'unexplained' ? (String) unexplained(refused('problem', why, '')).get('message') : null, KvellAccessNow.moment());
        // What the job found is the page's from here on; if it is anything new, whether a page can work with it is tried again.
        if (text == null || text.equals(was)) save(new Kvell_Move__c(Id = row.Id, Stage__c = 'draft', Since__c = KvellAccessNow.moment(), Stopped__c = stopped, Found_At__c = text == null ? row.Found_At__c : readAt));
        else keepFound(new Kvell_Move__c(Id = row.Id, Asked__c = asked, Stopped__c = stopped), text, readAt);
    }

    /** Keeps what a look found, writes down that it is being tried, and has it tried. Text longer than there is room for is too large already. */
    private static void keepFound(Kvell_Move__c row, String text, Datetime readAt) {
        Kvell_Move__c after = new Kvell_Move__c(Id = row.Id, Stage__c = 'looking', Since__c = KvellAccessNow.moment(), Found_At__c = readAt, Stopped__c = row.Stopped__c, Fits__c = 'trying');
        try {
            putText(after, text);
        } catch (KvellAccessStore.UnreadableException e) {
            putText(after, null);
            after.Stage__c = 'draft';
            after.Fits__c = 'no';
        }
        save(after);
        if (after.Fits__c == 'trying') startIfItCan('try', row.Asked__c);
    }

    /** For the step after a look (KvellMoveStep): whether a page can work out this move in one call. Should Salesforce stop it, the record goes on saying `trying`, and the job that it failed. */
    public static void tryIt(String asked) {
        Kvell_Move__c row = kept();
        if (awaitedOf(row, asked) == null || row.Fits__c != 'trying') return;
        Boolean small = KvellMoveFacts.isSmallEnough(textOf(row), row.Opened_By__c);
        try {
            row = locked();
        } catch (KvellAccessStore.BusyException e) {
            startIfItCan('try', asked); // not a word about the center's size
            return;
        }
        if (awaitedOf(row, asked) == null) return;
        save(new Kvell_Move__c(Id = row.Id, Stage__c = 'draft', Since__c = KvellAccessNow.moment(), Fits__c = small ? 'yes' : 'no'));
    }

    // ---------- the switch ----------

    /**
     * The one save that moves the center over, or why it isn't: null when it is. The record is locked, the hold counts and the yes is its own.
     * What the yes was said to is the text and the answers still kept, which nobody can change while it is held; so the mark is right when
     * this look gives that very text, and the same comparison follows from it.
     */
    private static String switchOver(Kvell_Move__c row, String text, Boolean isSteady) {
        if (!runsTheAccount(row.Opened_By__c)) return 'notYours';
        if (KvellAccessStore.movedOverByNow()) return 'moved';
        String queue = queueNow(row);
        if (!'ready'.equals(queue)) return 'hasPeople'.equals(queue) ? 'queueHasPeople' : 'notReady';
        if (!isSteady || !text.equals(textOf(row))) return 'shown';
        Map<String, Object> facts = KvellMoveFacts.factsIn(text);
        Map<String, Object> move = KvellMoveFacts.worked(facts, answersOf(row), row.Opened_By__c);
        String why = 'unreadable'.equals((String) move.get('Stop')) ? 'unexplained' : whyNotMoved(move);
        if (why != null) return why;

        Map<String, Object> center = (Map<String, Object>) move.get('Center');
        List<Object> places = new List<Object>();
        List<Kvell_Change__c> lines = new List<Kvell_Change__c>();
        for (Map<String, Object> location : KvellMay.records(facts.get('Locations'))) {
            places.add(location.get('Id'));
            lines.add(new Kvell_Change__c(Center__c = (Id) (String) location.get('Id'), Label__c = LINE, Area__c = 'Setup', Action__c = 'Changed', Group__c = GROUP_ID, Records__c = '[]'));
        }
        List<Object> supers = new List<Object>();
        for (Map<String, Object> user : KvellMay.records(center.get('users'))) if (KvellMay.isSuper(user)) supers.add(user.get('Id'));
        List<Object> compared = new List<Object>{ places, KvellMoveFacts.comparison(facts, (List<Object>) move.get('Opens')), supers };
        Map<String, Object> answers = answersOf(row);
        for (String name : TYPED) answers.remove(name);

        Datetime now = KvellAccessNow.moment();
        Savepoint asItWas = Database.setSavepoint(); // past the lock, which a rollback to here keeps
        try {
            switching = true;
            try {
                KvellAccessStore.moveOver(center, (List<Object>) move.get('Entries'));
            } finally {
                switching = false;
            }
            insert as system lines;
            Kvell_Move__c after = new Kvell_Move__c(Id = row.Id, Stage__c = 'moved', Since__c = now, Ends_At__c = now.addDays(DAYS), Stopped__c = null, Answers__c = KvellMoveFacts.answersText(answers));
            putText(after, JSON.serialize(compared));
            save(after);
            if (Test.isRunningTest() && failInTest) throw new UnexplainedException('failed');
            return null;
        } catch (Exception e) {
            Database.rollback(asItWas);
            KvellAccessStore.movedOverByNow(); // nothing of it is remembered
            // The words are the page's; what went wrong is in the support log.
            if (!(e instanceof KvellAccessStore.UnreadableException)) KvellAnswers.supportCode('Moving the center over', e);
            return 'notKept';
        }
    }

    /** For KvellAccessStore.moveOver alone: whether it is the switch that asks, while a move can be opened at all. */
    public static Boolean isSwitching() {
        return switching && mayMove();
    }

    private static String stoppedBy(String reason, String message, Datetime at) {
        String words = message != null ? message : WHY.get(reason);
        if (!words.containsIgnoreCase('nothing was')) words += ' Nothing was moved.';
        return JSON.serialize(new Map<String, Object>{ 'at' => KvellAccessNow.written(at), 'why' => reason, 'message' => words });
    }

    // ---------- after the switch ----------

    /** What is left to do in Salesforce of a center moved over, in the order it is done, for People and access; nothing where there was no move. */
    public static List<Object> left() {
        Kvell_Move__c row = stage();
        return row == null || !isMoved(row) ? new List<Object>() : left(row);
    }

    /** Each { What, Location, User, Group } with only the fields it needs: `job`, `location`, `oldPermission`, `matching`. */
    private static List<Object> left(Kvell_Move__c row) {
        List<Object> found = new List<Object>();
        if (!KvellMoveStep.isScheduled(row.Since__c)) found.add(new Map<String, Object>{ 'What' => 'job' });
        for (Id location : KvellAccessDepartments.notGiven()) found.add(new Map<String, Object>{ 'What' => 'location', 'Location' => (String) location });
        found.addAll(KvellAccessSets.oldPermissionLeft());
        if (row.Stage__c != 'done') found.add(new Map<String, Object>{ 'What' => 'matching' });
        return found;
    }

    /** For a super admin's "Put this right" (KvellPeople.finish, which has asked who they are): goes on with all that the move left. Whether its steps are under way, which end by matching every share. */
    public static Boolean goOn() {
        Kvell_Move__c row = stage();
        return row != null && isMoved(row) && goOn(row);
    }

    private static Boolean goOn(Kvell_Move__c row) {
        if (isRunning(TIDYING_JOBS)) return true;
        if (left(row).isEmpty()) return false;
        startIfItCan('schedule', null);
        return true;
    }

    /** For KvellAccessJob, when it has found or put right every share: the move is done when nothing else of it is left. */
    public static void sharesAreRight() {
        Kvell_Move__c row = stage();
        if (row == null || row.Stage__c != 'moved' || left(row).size() > 1) return; // the one is this matching
        save(new Kvell_Move__c(Id = row.Id, Stage__c = 'done', Since__c = KvellAccessNow.moment()));
    }

    /** Since when the center is moved over, or its move done; null where there was no move. */
    public static Datetime since() {
        Kvell_Move__c row = stage();
        return row == null || !isMoved(row) ? null : row.Since__c;
    }

    private static Boolean isMoved(Kvell_Move__c row) {
        return row.Stage__c == 'moved' || row.Stage__c == 'done';
    }

    // ---------- the jobs ----------

    private static final Set<String> BEFORE_JOBS = new Set<String>{ 'KvellMoveLook', 'KvellMoveStep' };
    private static final Set<String> TIDYING_JOBS = new Set<String>{ 'KvellMoveTidy', 'KvellMoveStep' };
    /** The last thing the tidying does is one run of the job that matches shares. */
    private static final Set<String> AFTER_JOBS = new Set<String>{ 'KvellMoveTidy', 'KvellMoveStep', 'KvellAccessJob' };

    private static Boolean isRunning(Set<String> jobs) {
        if (Test.isRunningTest() && runningInTest != null) return runningInTest;
        return ![
            SELECT Id FROM AsyncApexJob
            WHERE JobType IN ('BatchApex', 'Queueable') AND ApexClass.Name IN :jobs AND Status IN ('Holding', 'Queued', 'Preparing', 'Processing') WITH SYSTEM_MODE LIMIT 1
        ].isEmpty();
    }

    /** Whether the step that tried a move since then failed: it catches what it can, so Salesforce ended it, for taking too much. */
    private static Boolean wasEnded(Datetime since) {
        if (Test.isRunningTest() && endedInTest != null) return endedInTest;
        return ![
            SELECT Id FROM AsyncApexJob
            WHERE JobType = 'Queueable' AND ApexClass.Name = 'KvellMoveStep' AND Status = 'Failed' AND CreatedDate >= :since WITH SYSTEM_MODE LIMIT 1
        ].isEmpty();
    }

    /** Starts one job of the move: `look`, `tidy`, or a step of KvellMoveStep. It fails when Salesforce takes no more jobs just now. */
    private static void start(String what, String asked) {
        if (Test.isRunningTest() && askedInTest != null) askedInTest.add(what);
        else if (what.equals('look')) Database.executeBatch(new KvellMoveLook(asked), 1);
        else if (what.equals('tidy')) Database.executeBatch(new KvellMoveTidy(), 1);
        else System.enqueueJob(new KvellMoveStep(what, asked));
    }

    /** The same from a job, whose own work must stay: when Salesforce takes no more just now, the page or a super admin goes on. */
    public static void startIfItCan(String what, String asked) {
        try {
            start(what, asked);
        } catch (AsyncException e) {
            System.debug(LoggingLevel.WARN, 'The move\'s next step was not started now: ' + e.getMessage());
        }
    }

    // ---------- the record ----------

    /**
     * The record as it is by now, in memory alone: a hold that ran out is a draft again, and says so; and so is a look with no job left
     * to end it. One left trying the move is too large only when Salesforce ended the job that tried. When that job never ran, or was called
     * off, nobody knows, and it is as if no look had finished: "Look again".
     */
    private static void settle(Kvell_Move__c row) {
        if (row.Stage__c == 'holding' && !isHeld(row)) {
            row.Stopped__c = stoppedBy('ranOut', null, holdEnds(row));
            row.Since__c = holdEnds(row);
            row.Stage__c = 'draft';
        } else if (row.Stage__c == 'looking' && !isRunning(BEFORE_JOBS)) {
            row.Stage__c = 'draft';
            if (row.Fits__c == 'trying') row.Fits__c = wasEnded(row.Since__c) ? 'no' : null;
        }
    }

    /** Only how far it is and since when, without the long texts; null when there is none. */
    private static Kvell_Move__c stage() {
        for (Kvell_Move__c row : [SELECT Id, Stage__c, Since__c FROM Kvell_Move__c WHERE Key__c = :KEY WITH SYSTEM_MODE]) return row;
        return null;
    }

    private static Kvell_Move__c kept() {
        for (Kvell_Move__c row : [
            SELECT Id, Stage__c, Since__c, Ends_At__c, Opened_By__c, Asked__c, Stopped__c, Answers__c, Draft_Number__c, Found_At__c, Fits__c,
                Body_1__c, Body_2__c, Body_3__c, Body_4__c, Looked_At__c, Looked_By__c
            FROM Kvell_Move__c WHERE Key__c = :KEY WITH SYSTEM_MODE
        ]) return row;
        return null;
    }

    /** The same, holding back every other change to it, and the three that wait for a move, until this save ends. BusyException when one of them holds it. */
    private static Kvell_Move__c locked() {
        try {
            if (Test.isRunningTest() && busyInTest) throw new QueryException('Record Currently Unavailable: the record is being modified by another user.');
            List<Kvell_Move__c> rows = [
                SELECT Id, Stage__c, Since__c, Ends_At__c, Opened_By__c, Asked__c, Stopped__c, Answers__c, Draft_Number__c, Found_At__c, Fits__c,
                    Body_1__c, Body_2__c, Body_3__c, Body_4__c, Looked_At__c, Looked_By__c
                FROM Kvell_Move__c WHERE Key__c = :KEY WITH SYSTEM_MODE FOR UPDATE
            ];
            return rows.isEmpty() ? null : rows[0];
        } catch (QueryException e) {
            if (KvellAccessStore.isBusy(e)) throw new KvellAccessStore.BusyException();
            throw e;
        }
    }

    private static void save(Kvell_Move__c row) {
        saving = true;
        try {
            if (row.Id == null) insert as system row;
            else update as system row;
        } finally {
            saving = false;
        }
    }

    /** For the record's trigger alone: refuses these rows, whoever saves them, unless this class is saving, or KvellAccessStore its copy; and deleting or restoring it always. */
    public static void guard(List<Kvell_Move__c> rows, Boolean isOurs) {
        if ((saving || KvellAccessStore.isCopying()) && isOurs) return;
        if (Test.isRunningTest() && pastInTest) return;
        for (Kvell_Move__c row : rows) row.addError(NOT_BY_HAND);
    }

    /** What is cut across the four long texts, whole; null for none. */
    private static String textOf(Kvell_Move__c row) {
        String text = '';
        for (SObjectField body : BODIES) if (row.get(body) != null) text += (String) row.get(body);
        return text.length() == 0 ? null : text;
    }

    private static void putText(Kvell_Move__c row, String text) {
        List<String> pieces = text == null ? new List<String>() : KvellAccessStore.cut(text);
        for (Integer i = 0; i < BODIES.size(); i++) row.put(BODIES[i], i < pieces.size() ? pieces[i] : null);
    }
}
