/**
 * A made-up center being moved over to People and access, for tests alone (docs/engineering/access-move.md, "Rehearsing it"). It goes
 * through KvellMove as a person would, and does each job Kvell asks for here and now, one at a time, since a test may have Salesforce
 * run only one of its own. Every name is invented.
 */
@IsTest
public without sharing class KvellTestMove {
    public static Map<String, User> people = new Map<String, User>();
    public static Map<String, Id> places = new Map<String, Id>();

    /** Who runs the account: a system administrator, so Salesforce shows them everything, with these permission sets. Call it inside System.runAs. */
    public static User runner(String first, List<String> sets) {
        User u = KvellTestAccess.person(first, sets, null);
        update new User(Id = u.Id, ProfileId = [SELECT Id FROM Profile WHERE Name = 'System Administrator' LIMIT 1].Id);
        return u;
    }

    /** Lets this test open a move, knows who and what was made, and keeps the jobs asked for in place of starting them. Call it first in each test, and after making people. */
    public static void meet() {
        people = KvellTestAccess.people();
        places = KvellTestAccess.locations();
        KvellMove.movesInTest = true;
        KvellMove.askedInTest = new List<String>();
        KvellMove.runningInTest = true;
        KvellMoveFacts.knownInTest = new Map<Id, User>(people.values()).keySet();
    }

    public static String idOf(String first) {
        return (String) people.get(first).Id;
    }

    /** Someone chosen for a location, as Setup keeps it. */
    public static void choose(String first, String place) {
        insert new Kvell_Center__Share(ParentId = places.get(place), UserOrGroupId = people.get(first).Id, RowCause = 'Chosen__c', AccessLevel = 'Edit');
    }

    /** Maple every admin's, Birch for Dana, Cedar Blake's own; two hold the old permission; Riley and Morgan each run the account. For a setup method. */
    public static void makeUsual() {
        System.runAs(new User(Id = UserInfo.getUserId())) {
            for (String first : new List<String>{ 'Dana', 'Blake', 'Sam' }) KvellTestAccess.person(first, new List<String>{ 'Kvell_Admin' }, null);
            for (String first : new List<String>{ 'Oakley', 'Casey' }) KvellTestAccess.person(first, new List<String>{ 'Kvell_Admin', 'Kvell_Overseer' }, null);
            runner('Riley', new List<String>{ 'Kvell_Admin' });
            runner('Morgan', new List<String>());
        }
        KvellTestLocations.add('Maple Example', KvellTestAccess.ZONE);
        KvellTestLocations.forPeopleChosen('Birch Example', KvellTestAccess.ZONE);
        KvellTestLocations.forPeopleChosen('Cedar Example', KvellTestAccess.ZONE);
        meet();
        own('Blake', 'Cedar');
        choose('Dana', 'Birch');
    }

    /** Everything answered there: the two who run the account left out, and both holders of the old permission super admins. */
    public static Map<String, Object> usual() {
        return new Map<String, Object>{ 'Keep' => each(new List<String>{ '-Riley', '-Morgan' }), 'Supers' => each(new List<String>{ 'Oakley', 'Casey' }), 'Name' => 'Example Center' };
    }

    /** Their own location. Salesforce takes a location's shares by hand away as it changes hands, so this comes before any. */
    public static void own(String first, String place) {
        update new Kvell_Center__c(Id = places.get(place), OwnerId = people.get(first).Id);
    }

    /** Answered, said yes to, and moved over, the look having found just what it found before: the last piece of the job alone, for the queries it saves. */
    public static void move(Map<String, Object> answers) {
        answer(answers);
        ok(yes(), 'the yes');
        switchNow();
    }

    /** The last piece of the job of a yes, by itself: the look found just what it found before. */
    public static void lastPiece() {
        KvellMove.askedInTest.clear();
        Kvell_Move__c held = row();
        fresh();
        System.runAs(people.get('Riley')) {
            KvellMove.found(held.Asked__c, held.Body_1__c, KvellAccessNow.moment(), true);
        }
        fresh();
    }

    /** The same, which must move the center over. */
    public static void switchNow() {
        lastPiece();
        Assert.areEqual('moved', row().Stage__c, 'moved over: ' + row().Stopped__c);
    }

    // ---------- opening it, and the jobs ----------

    public static void open(String first) {
        System.runAs(people.get(first)) {
            KvellMove.open();
        }
    }

    /** Opened by Riley, and looked at. */
    public static void openAndLook() {
        open('Riley');
        work();
    }

    /** Does every job asked for, and each that asks for. */
    public static void work() {
        while (!KvellMove.askedInTest.isEmpty()) workOne();
    }

    /** Does the next job asked for, as Riley, by the id kept now. */
    public static String workOne() {
        String what = KvellMove.askedInTest.remove(0);
        work(what, row().Asked__c);
        return what;
    }

    /** Does this job, for the look or the yes with this id, as in a save of its own. */
    public static void work(String what, String asked) {
        fresh();
        System.runAs(people.get('Riley')) {
            if (what == 'look') run(new KvellMoveLook(asked));
            else if (what == 'tidy') run(new KvellMoveTidy());
            else if (what == 'match') KvellTestAccess.run(false); // the step only starts this one
            else new KvellMoveStep(what, asked).execute(null);
        }
        fresh();
    }

    private static void run(KvellMoveLook job) {
        Iterator<String> pieces = job.start(null).iterator();
        while (pieces.hasNext()) job.execute(null, new List<String>{ pieces.next() });
        job.finish(null);
    }

    private static void run(KvellMoveTidy job) {
        Iterator<String> pieces = job.start(null).iterator();
        while (pieces.hasNext()) job.execute(null, new List<String>{ pieces.next() });
        job.finish(null);
    }

    /** What a new transaction would find. */
    public static void fresh() {
        KvellAccessStore.moved = null;
        KvellAccessStore.letGo();
    }

    // ---------- the record and the two calls ----------

    public static Kvell_Move__c row() {
        return [
            SELECT Id, Stage__c, Since__c, Ends_At__c, Opened_By__c, Asked__c, Stopped__c, Answers__c, Draft_Number__c, Fits__c, Body_1__c, Looked_At__c, Looked_By__c
            FROM Kvell_Move__c
        ];
    }

    /** This changed in the record, past its trigger. */
    public static void tamper(Kvell_Move__c after) {
        after.Id = [SELECT Id FROM Kvell_Move__c].Id;
        KvellMove.pastInTest = true;
        update after;
        KvellMove.pastInTest = false;
    }

    public static Map<String, Object> page(String first) {
        fresh();
        Map<String, Object> answer;
        System.runAs(people.get(first)) {
            answer = KvellMove.page();
        }
        // As the screen gets it: a value that can't be sent would fail here.
        return (Map<String, Object>) JSON.deserializeUntyped(JSON.serialize(answer));
    }

    public static Map<String, Object> page() {
        return page('Riley');
    }

    public static Map<String, Object> sentText(String first, String text) {
        fresh();
        Map<String, Object> answer;
        System.runAs(people.get(first)) {
            answer = KvellMove.change(text);
        }
        return answer;
    }

    public static Map<String, Object> sent(Map<String, Object> change) {
        return sentText('Riley', JSON.serialize(change));
    }

    public static Map<String, Object> doing(String what) {
        return new Map<String, Object>{ 'do' => what };
    }

    /** Keeps these answers, which must be taken. */
    public static void answer(Map<String, Object> answers) {
        ok(sent(new Map<String, Object>{ 'do' => 'answer', 'answers' => answers, 'draft' => row().Draft_Number__c.intValue() }), 'the answers');
    }

    public static Map<String, Object> yes() {
        return sent(new Map<String, Object>{ 'do' => 'yes', 'mark' => page().get('mark') });
    }

    public static void ok(Map<String, Object> answer, String what) {
        Assert.areEqual(new Map<String, Object>{ 'ok' => true }, answer, what);
    }

    public static void refused(String why, String message, Map<String, Object> answer, String what) {
        Assert.areEqual(false, answer.get('ok'), what);
        Assert.areEqual(why, answer.get('why'), what + ': ' + answer);
        Assert.areEqual(message, answer.get('message'), what);
        Assert.areEqual('shown'.equals(why) ? 'changed' : 'refused', answer.get('kind'), what);
    }

    // ---------- answers, and what a page says ----------

    /** Each { User, Yes }, "Dana" for a yes and "-Dana" for a no. */
    public static List<Object> each(List<String> said) {
        List<Object> found = new List<Object>();
        for (String one : said) found.add(new Map<String, Object>{ 'User' => idOf(one.removeStart('-')), 'Yes' => !one.startsWith('-') });
        return found;
    }

    /** What is asked, as "keep Riley", "place Dana Maple" or "name". */
    public static Set<String> asked(Map<String, Object> page) {
        Set<String> found = new Set<String>();
        for (Object raw : (List<Object>) page.get('ask')) {
            Map<String, Object> one = (Map<String, Object>) raw;
            List<String> words = new List<String>{ (String) one.get('What') };
            if (one.get('User') != null) words.add(first(one.get('User')));
            if (one.get('Users') != null) for (Object user : (List<Object>) one.get('Users')) words.add(first(user));
            if (one.get('Location') != null) words.add(place(one.get('Location')));
            found.add(String.join(words, ' '));
        }
        return found;
    }

    /** Who opens what before and after, as "Maple Dana everyone > inCharge", with why where they differ. */
    public static Set<String> opens(Map<String, Object> page) {
        Set<String> found = new Set<String>();
        for (Object raw : (List<Object>) page.get('opens')) {
            Map<String, Object> one = (Map<String, Object>) raw;
            List<String> today = new List<String>();
            for (Object how : (List<Object>) one.get('Today')) today.add((String) how);
            found.add(place(one.get('Location')) + ' ' + first(one.get('User')) + ' ' + String.join(today, '+') + ' > ' + one.get('After') + (one.get('Why') == null ? '' : ' ' + one.get('Why')));
        }
        return found;
    }

    /** The check of a page after the move, as "Maple Dana inCharge = inCharge", with the entry's `What` where one of the two is null. */
    public static Set<String> checked(Map<String, Object> page) {
        Set<String> found = new Set<String>();
        for (Object raw : (List<Object>) ((Map<String, Object>) page.get('check')).get('opens')) {
            Map<String, Object> one = (Map<String, Object>) raw;
            String entry = !one.containsKey('Entry') ? '' : one.get('Entry') == null ? ' unexplained' : ' ' + ((Map<String, Object>) one.get('Entry')).get('What');
            found.add(place(one.get('Location')) + ' ' + first(one.get('User')) + ' ' + one.get('After') + ' = ' + one.get('Now') + entry);
        }
        return found;
    }

    /** What is left, as "job", "location Maple" or "oldPermission Oakley". */
    public static List<String> left(Map<String, Object> page) {
        List<String> found = new List<String>();
        for (Object raw : (List<Object>) ((Map<String, Object>) page.get('salesforce')).get('left')) {
            Map<String, Object> one = (Map<String, Object>) raw;
            String said = (String) one.get('What');
            if (one.get('Location') != null) said += ' ' + place(one.get('Location'));
            if (one.get('User') != null) said += ' ' + first(one.get('User'));
            if (one.get('Group') != null) said += ' by ' + one.get('Group');
            found.add(said);
        }
        return found;
    }

    /** Why the last yes stopped; null when none did. */
    public static String stopped() {
        Map<String, Object> said = (Map<String, Object>) ((Map<String, Object>) page().get('salesforce')).get('stopped');
        return said == null ? null : (String) said.get('why');
    }

    public static String first(Object id) {
        for (String name : people.keySet()) if (idOf(name) == (String) id) return name;
        return 'someone else';
    }

    public static String place(Object id) {
        for (String name : places.keySet()) if ((String) places.get(name) == (String) id) return name;
        return 'a location that is gone';
    }

    /** Nothing about access has begun, and nobody's location has changed hands. */
    public static void assertNotMoved(String what) {
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Access__c], what + ': no access record');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Access_Entry__c], what + ': nor an entry');
        Assert.areEqual(0, [SELECT COUNT() FROM Kvell_Change__c WHERE Group__c = :KvellMove.GROUP_ID], what + ': nor a line of history');
        Assert.areNotEqual('moved', row().Stage__c, what);
    }
}
