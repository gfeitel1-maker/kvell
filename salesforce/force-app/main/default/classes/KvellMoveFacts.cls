/**
 * What a center's move to People and access is worked out from, on Salesforce (docs/engineering/access-move.md, "Where each fact is
 * read" and "The comparison, and what stops it"): who there is, who opens which location today and why, written as one short text
 * that is kept with the move, and read back as the `facts` KvellMayMove is given. The page, the look and the switch all go by way of
 * that text, so two looks at a center in which nothing changed give the same text, and the same mark.
 *
 * For KvellMove and its look alone, which have asked who asks. Without sharing, in system mode: who opens what is about everyone.
 * It reads, and saves nothing.
 */
public without sharing class KvellMoveFacts {
    /** Why someone opens a location, in the order KvellMayMove wants them; one letter of the text says which are so, as a number from 1 to 15. */
    private static final List<String> REASONS = new List<String>{ 'old', 'owns', 'everyone', 'chosen' };
    private static final String DIGITS = '0123456789abcdef';
    /** One letter for Salesforce's own settings, for looking without saving, and for not opening it. */
    private static final String BY_SALESFORCE = 's';
    private static final String LOOKS = 'l';
    private static final String NOT_OPEN = '-';
    /** What Salesforce was found to show someone of a location, one letter each: they can save there too, or only look (LOOKS). */
    private static final String SAVES = 'e';
    /** How someone opens a location after, one letter each. */
    private static final Map<String, String> AFTER = new Map<String, String>{ 'inCharge' => 'c', 'above' => 'a', 'letIn' => 'l' };
    private static final Map<String, String> WHY = new Map<String, String>{ 'leftOut' => 'x', 'notSuper' => 'n', 'noName' => 'u', 'gain' => 'g' };
    private static final Integer FROM_FILES = 20;
    /** What an answer may hold (docs/engineering/access-move.md, "What the move is given"), in the order it is kept. */
    private static final List<String> ANSWER_NAMES = new List<String>{ 'Keep', 'Places', 'Supers', 'One', 'Same', 'Gains', 'Zone', 'Name', 'Titles' };
    /** The most characters the answers may have as they are kept: as many as their field holds. And what a title typed for one location may take of it. */
    @TestVisible
    private static Integer mostAnswers = 131072;
    private static final Integer A_TITLE = 200;
    /** The most a page's own working out may use when tried in a job: about two thirds of the 6,000,000 bytes and the 10,000 ms Salesforce gives a call. */
    @TestVisible
    private static Integer mostHeap = 4000000;
    @TestVisible
    private static Integer mostCpu = 6000;
    /** The only people a test has it know of, since the org it runs in has its own; it counts only while a test runs. */
    @TestVisible
    private static Set<Id> knownInTest;
    /** The account Kvell's mail runs as, in a test, which can make no address; it counts only while a test runs. */
    @TestVisible
    private static Id mailInTest;

    private class Person {
        private User account;
        private String uses;
        private Boolean old = false;
        private List<String> through = new List<String>();
    }

    private final String runner;
    private Id mail;
    /** By id, as the lists in the text are. */
    private final List<Kvell_Center__c> places;
    private final List<String> ids = new List<String>();
    private final Map<String, Person> people = new Map<String, Person>();
    /** The locations shared with every Kvell admin, and who was chosen for each. */
    private final Set<Id> everyones = new Set<Id>();
    private final Map<Id, Set<Id>> chosenAt = new Map<Id, Set<Id>>();
    /** The shares the tidying will delete that Kvell didn't make: [id, location, who or what it names]. */
    private final List<Object> othersShares = new List<Object>();
    /** All that Salesforce goes by to show someone a location and that can be read in one go: roles, and the members of each group a share names. */
    private final List<String> roundAbout = new List<String>();

    /** Reads everything but what Salesforce shows each person, which takes a query a person (KvellMoveLook). About 20 queries, whatever the center's size. */
    public KvellMoveFacts(String runner) {
        this.runner = runner;
        places = [SELECT Id, Name, OwnerId, Only_People_Chosen__c, Time_Zone__c FROM Kvell_Center__c WITH SYSTEM_MODE ORDER BY Id];
        Set<Id> named = new Set<Id>();
        for (Kvell_Center__c c : places) if (isPerson(c.OwnerId)) named.add(c.OwnerId);
        readShares(named);
        readPeople(named);
        readMail();
        readRoles();
    }

    private static Boolean isPerson(Id id) {
        return id != null && id.getSObjectType() == User.SObjectType;
    }

    private void readShares(Set<Id> named) {
        String everyone = Schema.Kvell_Center__Share.RowCause.Every_Kvell_Admin__c;
        String chosen = Schema.Kvell_Center__Share.RowCause.Chosen__c;
        List<Kvell_Center__Share> others = new List<Kvell_Center__Share>();
        Set<Id> groups = new Set<Id>();
        for (Kvell_Center__Share row : [SELECT Id, ParentId, UserOrGroupId, RowCause, AccessLevel FROM Kvell_Center__Share WITH SYSTEM_MODE ORDER BY Id]) {
            String cause = row.RowCause;
            roundAbout.add(row.Id + ' ' + row.ParentId + ' ' + row.UserOrGroupId + ' ' + cause + ' ' + row.AccessLevel);
            if (isPerson(row.UserOrGroupId)) named.add(row.UserOrGroupId);
            else groups.add(row.UserOrGroupId);
            if (cause == everyone) {
                everyones.add(row.ParentId);
            } else if (cause == chosen) {
                if (!chosenAt.containsKey(row.ParentId)) chosenAt.put(row.ParentId, new Set<Id>());
                chosenAt.get(row.ParentId).add(row.UserOrGroupId);
            } else if (KvellAccessShares.canDelete(cause)) {
                others.add(row);
            }
        }
        for (GroupMember m : [SELECT Id, GroupId, UserOrGroupId FROM GroupMember WHERE GroupId IN :groups WITH SYSTEM_MODE ORDER BY Id]) roundAbout.add(m.GroupId + ' ' + m.UserOrGroupId);
        Set<Id> theirs = new Set<Id>();
        for (Kvell_Center__Share row : others) theirs.add(row.UserOrGroupId);
        Map<Id, String> names = new Map<Id, String>();
        if (!theirs.isEmpty()) {
            for (User u : [SELECT Id, Name FROM User WHERE Id IN :theirs WITH SYSTEM_MODE]) names.put(u.Id, u.Name);
            // A role's group has no name of its own to show, only the role's.
            for (Group g : [SELECT Id, Name, DeveloperName, Type FROM Group WHERE Id IN :theirs WITH SYSTEM_MODE]) {
                names.put(g.Id, String.isNotBlank(g.Name) ? g.Name : String.isNotBlank(g.DeveloperName) ? g.DeveloperName : g.Type);
            }
        }
        for (Kvell_Center__Share row : others) othersShares.add(new List<Object>{ (String) row.Id, (String) row.ParentId, names.containsKey(row.UserOrGroupId) ? names.get(row.UserOrGroupId) : (String) row.UserOrGroupId });
    }

    /**
     * Everyone who holds Kvell Admin or the old permission, off or not; every active person any other permission set or profile lets read
     * locations; and everyone `named` as an owner or in a share.
     */
    private void readPeople(Set<Id> named) {
        Set<Id> reading = KvellAccessInSalesforce.setsReading();
        reading.addAll(KvellAccessInSalesforce.setsSeeingAll());
        Set<String> kvells = new Set<String>{ KvellAccess.ADMIN_SET, KvellAccess.OVERSEER_SET };
        Map<Id, String> labels = new Map<Id, String>(); // as each is called on the page
        Set<Id> admins = new Set<Id>();
        Set<Id> olds = new Set<Id>();
        for (PermissionSet s : [SELECT Id, Name, Label, IsOwnedByProfile, Profile.Name FROM PermissionSet WHERE Id IN :reading OR Name IN :kvells WITH SYSTEM_MODE]) {
            labels.put(s.Id, s.IsOwnedByProfile ? s.Profile.Name : s.Label);
            if (s.Name == KvellAccess.ADMIN_SET) admins.add(s.Id);
            if (s.Name == KvellAccess.OVERSEER_SET) olds.add(s.Id);
        }
        Set<Id> sets = labels.keySet();
        Map<Id, Set<Id>> setsOfGroup = new Map<Id, Set<Id>>();
        Set<Id> groupsOfKvells = new Set<Id>();
        for (PermissionSetGroupComponent c : [SELECT PermissionSetGroupId, PermissionSetId FROM PermissionSetGroupComponent WHERE PermissionSetId IN :sets WITH SYSTEM_MODE]) {
            if (!setsOfGroup.containsKey(c.PermissionSetGroupId)) setsOfGroup.put(c.PermissionSetGroupId, new Set<Id>());
            setsOfGroup.get(c.PermissionSetGroupId).add(c.PermissionSetId);
            if (admins.contains(c.PermissionSetId) || olds.contains(c.PermissionSetId)) groupsOfKvells.add(c.PermissionSetGroupId);
        }
        Set<Id> groups = setsOfGroup.keySet();
        Map<Id, Set<Id>> held = new Map<Id, Set<Id>>();
        for (PermissionSetAssignment a : [
            SELECT AssigneeId, PermissionSetId, PermissionSetGroupId FROM PermissionSetAssignment
            WHERE (PermissionSetId IN :sets OR PermissionSetGroupId IN :groups)
            AND (Assignee.IsActive = true OR PermissionSet.Name IN :kvells OR PermissionSetGroupId IN :groupsOfKvells) WITH SYSTEM_MODE
        ]) {
            if (!held.containsKey(a.AssigneeId)) held.put(a.AssigneeId, new Set<Id>());
            if (a.PermissionSetGroupId == null) held.get(a.AssigneeId).add(a.PermissionSetId);
            else if (setsOfGroup.containsKey(a.PermissionSetGroupId)) held.get(a.AssigneeId).addAll(setsOfGroup.get(a.PermissionSetGroupId));
        }
        Set<Id> everyone = held.keySet().clone();
        everyone.addAll(named);
        if (Test.isRunningTest() && knownInTest != null) everyone.retainAll(knownInTest);
        Set<Id> frozen = new Set<Id>();
        for (UserLogin login : [SELECT UserId FROM UserLogin WHERE UserId IN :everyone AND IsFrozen = true WITH SYSTEM_MODE]) frozen.add(login.UserId);
        for (User u : [SELECT Id, Name, Email, IsActive, UserRoleId FROM User WHERE Id IN :everyone WITH SYSTEM_MODE ORDER BY Id]) {
            Person one = new Person();
            one.account = u;
            Boolean isAdmin = false;
            if (held.containsKey(u.Id)) {
                for (Id setId : held.get(u.Id)) {
                    if (olds.contains(setId)) one.old = true;
                    if (admins.contains(setId)) isAdmin = true;
                    else if (labels.get(setId) != null && !one.through.contains(labels.get(setId))) one.through.add(labels.get(setId));
                }
            }
            one.through.sort();
            one.uses = !u.IsActive || frozen.contains(u.Id) ? 'no' : isAdmin ? 'yes' : one.through.isEmpty() ? 'no' : 'otherSet';
            if (one.uses != 'otherSet') one.through.clear();
            ids.add((String) u.Id);
            people.put((String) u.Id, one);
        }
    }

    private void readMail() {
        mail = mailAccount();
    }

    /** The account Kvell's own email address runs as; null when there is none. Three queries. */
    public static Id mailAccount() {
        if (Test.isRunningTest() && mailInTest != null) return mailInTest;
        Set<Id> readers = new Map<Id, ApexClass>([SELECT Id FROM ApexClass WHERE Name = 'KvellRequestEmail' WITH SYSTEM_MODE]).keySet();
        Set<Id> services = new Map<Id, EmailServicesFunction>([SELECT Id FROM EmailServicesFunction WHERE ApexClassId IN :readers WITH SYSTEM_MODE]).keySet();
        for (EmailServicesAddress address : [SELECT RunAsUserId FROM EmailServicesAddress WHERE FunctionId IN :services WITH SYSTEM_MODE ORDER BY Id LIMIT 1]) return address.RunAsUserId;
        return null;
    }

    private void readRoles() {
        for (UserRole r : [SELECT Id, ParentRoleId FROM UserRole WITH SYSTEM_MODE ORDER BY Id]) roundAbout.add(r.Id + ' ' + r.ParentRoleId);
    }

    // ---------- what the look asks ----------

    /** Every location, in the order what is shown is written in. */
    public List<Id> locations() {
        List<Id> found = new List<Id>();
        for (Kvell_Center__c c : places) found.add(c.Id);
        return found;
    }

    /** Whom to ask Salesforce about: everyone who can sign in and whom something lets read locations. */
    public List<Id> toAsk() {
        List<Id> found = new List<Id>();
        for (String id : ids) if (people.get(id).uses != 'no') found.add((Id) id);
        return found;
    }

    /** What Salesforce shows this person, one letter for each of these locations in order. One query for each 200. */
    public static String shownTo(Id person, List<Id> locations) {
        Map<Id, String> found = new Map<Id, String>();
        List<Id> some = new List<Id>();
        for (Integer i = 0; i < locations.size(); i++) {
            some.add(locations[i]);
            if (some.size() < 200 && i < locations.size() - 1) continue;
            for (UserRecordAccess r : [SELECT RecordId, HasReadAccess, HasEditAccess FROM UserRecordAccess WHERE UserId = :person AND RecordId IN :some WITH SYSTEM_MODE]) {
                if (r.HasReadAccess) found.put(r.RecordId, r.HasEditAccess ? SAVES : LOOKS);
            }
            some = new List<Id>();
        }
        List<String> letters = new List<String>();
        for (Id location : locations) letters.add(found.containsKey(location) ? found.get(location) : NOT_OPEN);
        return String.join(letters, '');
    }

    /** A digest of everything read here, so that the look can tell whether any of it changed while it was asking about people. */
    public String print() {
        List<Object> read = new List<Object>{ roundAbout, othersShares, mail };
        for (Kvell_Center__c c : places) read.add(new List<Object>{ c.Id, c.Name, c.OwnerId, c.Only_People_Chosen__c, c.Time_Zone__c });
        for (String id : ids) {
            Person one = people.get(id);
            read.add(new List<Object>{ id, one.account.Name, one.account.Email, one.account.UserRoleId, one.uses, one.old, one.through });
        }
        return digest(JSON.serialize(read));
    }

    // ---------- the text ----------

    /**
     * All of it as one text, `shown` being shownTo of each person asked about, in the order of `asked`: [locations, people, who opens what,
     * what names someone who can't use Kvell, shares]. A location is [id, name, zone]; a person [id, name, email, uses, through, old,
     * mail, runner]; and who opens what is one letter for each location, a line a person. Someone with another permission set who opens
     * nothing isn't in it: in an org shared with others that may be everyone who works there.
     */
    public String text(Map<Id, String> shown, List<Id> asked) {
        Map<Id, Integer> placeOf = new Map<Id, Integer>();
        for (Integer i = 0; i < asked.size(); i++) placeOf.put(asked[i], i);
        List<Object> locations = new List<Object>();
        for (Kvell_Center__c c : places) locations.add(new List<Object>{ (String) c.Id, c.Name, realZone(c.Time_Zone__c) });
        List<Object> everyone = new List<Object>();
        List<Object> opens = new List<Object>();
        List<Object> unusable = new List<Object>();
        for (String id : ids) {
            Person one = people.get(id);
            String letters = one.uses == 'no' ? null : shown.get((Id) id);
            List<String> line = new List<String>();
            Boolean opensAny = false;
            for (Kvell_Center__c c : places) {
                Integer place = placeOf.get(c.Id);
                String letter = letters == null || place == null ? NOT_OPEN : letters.substring(place, place + 1);
                String how = letter == NOT_OPEN ? NOT_OPEN : howOpen(one, c, letter);
                if (how != NOT_OPEN) opensAny = true;
                line.add(how);
                if (one.uses == 'no' && (c.OwnerId == (Id) id || isChosen(c.Id, (Id) id))) unusable.add(new List<Object>{ id, (String) c.Id });
            }
            if (one.uses == 'otherSet' && !opensAny) continue;
            if (one.uses == 'no' && one.old) unusable.add(new List<Object>{ id, null });
            everyone.add(new List<Object>{ id, String.isBlank(one.account.Name) ? null : one.account.Name, one.account.Email, one.uses, one.through, one.old, mail == (Id) id, id.equals(runner) });
            opens.add(String.join(line, ''));
        }
        return JSON.serialize(new List<Object>{ locations, everyone, opens, unusable, othersShares });
    }

    private Boolean isChosen(Id location, Id person) {
        return chosenAt.containsKey(location) && chosenAt.get(location).contains(person);
    }

    /** Every reason of Kvell's that is so, as one letter; else Salesforce's own. */
    private String howOpen(Person one, Kvell_Center__c c, String letter) {
        Integer sum = 0;
        if (one.old) sum += 1;
        if (c.OwnerId == one.account.Id) sum += 2;
        if (!c.Only_People_Chosen__c && everyones.contains(c.Id)) sum += 4;
        if (isChosen(c.Id, one.account.Id)) sum += 8;
        if (sum > 0) return DIGITS.substring(sum, sum + 1);
        return letter == LOOKS ? LOOKS : BY_SALESFORCE;
    }

    /** A zone Salesforce knows by that very name; null for any other text, which Apex would read as GMT. */
    public static String realZone(String zone) {
        return String.isBlank(zone) || !zone.equals(TimeZone.getTimeZone(zone).getID()) ? null : zone;
    }

    /** That text as the `facts` KvellMayMove is given, new ones each time. */
    public static Map<String, Object> factsIn(String text) {
        List<Object> all = (List<Object>) JSON.deserializeUntyped(text);
        List<Object> locations = new List<Object>();
        for (Object one : (List<Object>) all[0]) {
            List<Object> c = (List<Object>) one;
            locations.add(new Map<String, Object>{ 'Id' => c[0], 'Name' => c[1], 'Zone' => c[2] });
        }
        List<Object> everyone = new List<Object>();
        for (Object one : (List<Object>) all[1]) {
            List<Object> p = (List<Object>) one;
            everyone.add(new Map<String, Object>{
                'Id' => p[0], 'Name' => p[1], 'Email' => p[2], 'Uses' => p[3], 'Through' => p[4], 'Old' => p[5], 'Mail' => p[6], 'Runner' => p[7], 'CameIn' => true, 'Changed' => null
            });
        }
        List<Object> lines = (List<Object>) all[2];
        List<Object> opens = new List<Object>();
        for (Integer c = 0; c < locations.size(); c++) {
            for (Integer p = 0; p < everyone.size(); p++) {
                String letter = ((String) lines[p]).substring(c, c + 1);
                if (letter == NOT_OPEN) continue;
                opens.add(new Map<String, Object>{ 'User' => ((Map<String, Object>) everyone[p]).get('Id'), 'Location' => ((Map<String, Object>) locations[c]).get('Id'), 'How' => reasonsIn(letter) });
            }
        }
        List<Object> unusable = new List<Object>();
        for (Object one : (List<Object>) all[3]) unusable.add(new Map<String, Object>{ 'User' => ((List<Object>) one)[0], 'Location' => ((List<Object>) one)[1] });
        List<Object> shares = new List<Object>();
        for (Object one : (List<Object>) all[4]) {
            List<Object> s = (List<Object>) one;
            shares.add(new Map<String, Object>{ 'Id' => s[0], 'Location' => s[1], 'To' => s[2] });
        }
        return new Map<String, Object>{ 'Locations' => locations, 'People' => everyone, 'Opens' => opens, 'Unusable' => unusable, 'Shares' => shares };
    }

    private static List<Object> reasonsIn(String letter) {
        if (letter == BY_SALESFORCE) return new List<Object>{ 'salesforce' };
        if (letter == LOOKS) return new List<Object>{ 'look' };
        Integer sum = DIGITS.indexOf(letter);
        List<Object> found = new List<Object>();
        for (String reason : REASONS) {
            if (Math.mod(sum, 2) == 1) found.add(reason);
            sum = sum / 2;
        }
        return found;
    }

    /** The other way round: these reasons as one letter. */
    private static String letterOf(List<Object> how) {
        Integer sum = 0;
        Integer worth = 1;
        Set<Object> given = new Set<Object>(how);
        if (given.contains('salesforce')) return BY_SALESFORCE;
        if (given.contains('look')) return LOOKS;
        for (String reason : REASONS) {
            if (given.contains(reason)) sum += worth;
            worth = worth * 2;
        }
        return sum == 0 ? NOT_OPEN : DIGITS.substring(sum, sum + 1);
    }

    /** The facts of a center with nothing in it, to see by whether answers can be read. */
    public static Map<String, Object> none() {
        return factsIn('[[],[],[],[],[]]');
    }

    // ---------- the answers, as they are kept ----------

    /**
     * The answers as one text: what an answer may hold and no more, always in one order. `Places` can be thousands, one for each person and
     * location only Salesforce opens, so it is kept as { person: { as: [locations] } }, a third as long. They must be ones KvellMayMove can read.
     */
    public static String answersText(Map<String, Object> answers) {
        Map<String, Object> clean = new Map<String, Object>();
        for (String name : ANSWER_NAMES) {
            Object said = answers.get(name);
            if (said != null) clean.put(name, name == 'Places' ? byPerson(said) : said);
        }
        return JSON.serialize(clean);
    }

    private static Map<String, Map<String, List<Object>>> byPerson(Object places) {
        Map<String, Map<String, List<Object>>> found = new Map<String, Map<String, List<Object>>>();
        for (Map<String, Object> said : KvellMay.records(places)) {
            String user = (String) said.get('User');
            String how = (String) said.get('As');
            if (!found.containsKey(user)) found.put(user, new Map<String, List<Object>>());
            if (!found.get(user).containsKey(how)) found.get(user).put(how, new List<Object>());
            found.get(user).get(how).add(said.get('Location'));
        }
        return found;
    }

    /** That text as the `answers` KvellMayMove and the page are given, new ones each time. */
    public static Map<String, Object> answersIn(String text) {
        Map<String, Object> answers = (Map<String, Object>) JSON.deserializeUntyped(text);
        if (!answers.containsKey('Places')) return answers;
        Map<String, Object> places = (Map<String, Object>) answers.get('Places');
        List<Object> found = new List<Object>();
        for (String user : places.keySet()) {
            Map<String, Object> theirs = (Map<String, Object>) places.get(user);
            for (String how : theirs.keySet()) {
                for (Object location : (List<Object>) theirs.get(how)) found.add(new Map<String, Object>{ 'User' => user, 'Location' => location, 'As' => how });
            }
        }
        answers.put('Places', found);
        return answers;
    }

    /** Whether answers of so many characters fit where they are kept. */
    public static Boolean canKeep(Integer length) {
        return length <= mostAnswers;
    }

    // ---------- the move, worked out ----------

    /** KvellMayMove's answer for these facts and answers, now, by whoever is making the move. `Center` has the `zone` it would have, or null. */
    public static Map<String, Object> worked(Map<String, Object> facts, Map<String, Object> answers, String runner) {
        Map<String, Object> given = answers.clone();
        if (given.get('Zone') instanceof String && realZone((String) given.get('Zone')) == null) given.remove('Zone'); // asked again
        Set<String> zones = new Set<String>();
        for (Map<String, Object> c : KvellMay.records(facts.get('Locations'))) zones.add((String) c.get('Zone'));
        String zone = zones.size() == 1 ? new List<String>(zones)[0] : null;
        if (zone == null && given.get('Zone') instanceof String) zone = (String) given.get('Zone');
        return KvellMayMove.move(facts, given, new Map<String, Object>{
            'day' => KvellAccessNow.moment().format('yyyy-MM-dd', zone == null ? 'GMT' : zone), 'at' => KvellAccessNow.at(),
            'id' => KvellAccessNow.newId(new Map<String, Object>()), 'by' => runner, 'account' => 'salesforce'
        });
    }

    /**
     * Who opens what before and after, as [id, today, after, why] for each person who opens anything either way, each of the last three
     * one letter for each location: what the mark covers of `Opens`, and what is kept once the center is moved.
     */
    public static List<Object> comparison(Map<String, Object> facts, List<Object> opens) {
        Map<String, Integer> placeOf = new Map<String, Integer>();
        List<String> nothing = new List<String>();
        for (Map<String, Object> c : KvellMay.records(facts.get('Locations'))) {
            placeOf.put((String) c.get('Id'), nothing.size());
            nothing.add(NOT_OPEN);
        }
        Map<String, List<List<String>>> lines = new Map<String, List<List<String>>>();
        for (Object one : opens) {
            Map<String, Object> open = (Map<String, Object>) one;
            String user = (String) open.get('User');
            if (!lines.containsKey(user)) lines.put(user, new List<List<String>>{ nothing.clone(), nothing.clone(), nothing.clone() });
            Integer place = placeOf.get((String) open.get('Location'));
            lines.get(user)[0][place] = letterOf((List<Object>) open.get('Today'));
            if (open.get('After') != null) lines.get(user)[1][place] = AFTER.get((String) open.get('After'));
            if (open.get('Why') != null) lines.get(user)[2][place] = WHY.get((String) open.get('Why'));
        }
        List<Object> found = new List<Object>();
        for (Map<String, Object> person : KvellMay.records(facts.get('People'))) {
            String user = (String) person.get('Id');
            if (!lines.containsKey(user)) continue;
            found.add(new List<Object>{ user, String.join(lines.get(user)[0], ''), String.join(lines.get(user)[1], ''), String.join(lines.get(user)[2], '') });
        }
        return found;
    }

    /** How someone opens a location, by the letter a comparison has for it; null for not opening it. */
    public static String afterIn(String letter) {
        for (String how : AFTER.keySet()) if (AFTER.get(how) == letter) return how;
        return null;
    }

    /** The mark of what a page shows: a digest of the facts, the answers as they are kept, and who opens what before and after. `CameIn`, `Changed` and the moment are in none of them. */
    public static String mark(String text, String answers, List<Object> comparison) {
        return digest(text + '\n' + answers + '\n' + JSON.serialize(comparison));
    }

    private static String digest(String text) {
        return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(text)));
    }

    /**
     * Whether a page can work out this center's move in what Salesforce gives a call, tried here, in a job that has twice the memory and
     * six times the time: every person kept, whatever is still to be answered; and whether all its answers can be kept. Apex can't catch
     * running out of either, so a center too large even for that ends the job, and KvellMove, which wrote down that it was trying, knows
     * by that.
     */
    public static Boolean isSmallEnough(String text, String runner) {
        Integer began = Limits.getCpuTime();
        Map<String, Object> facts = factsIn(text);
        Map<String, Object> answers = everyoneKept(facts);
        Map<String, Object> move = worked(facts, answers, runner);
        List<Object> opens = (List<Object>) move.get('Opens');
        String kept = answersText(answers);
        if (opens != null) mark(text, kept, comparison(facts, opens));
        // The most the answers can come to: these, what is asked even so (its answer is no longer than the question), and a title typed for each location.
        Integer longest = kept.length() + JSON.serialize(move.get('Ask')).length() + ((List<Object>) facts.get('Locations')).size() * A_TITLE;
        // What is held at its fullest: the facts, the whole answer, and that answer as the text a screen is sent.
        String sent = JSON.serialize(move);
        return canKeep(longest) && Limits.getHeapSize() <= mostHeap && sent.length() <= mostHeap && Limits.getCpuTime() - began <= mostCpu;
    }

    /** Answers that keep everyone who can be kept, everywhere: the most a move of these facts can come to. */
    private static Map<String, Object> everyoneKept(Map<String, Object> facts) {
        List<Object> keep = new List<Object>();
        List<Object> supers = new List<Object>();
        for (Map<String, Object> person : KvellMay.records(facts.get('People'))) {
            if (person.get('Uses') != 'yes') {
                if (person.get('Uses') == 'otherSet') keep.add(new Map<String, Object>{ 'User' => person.get('Id'), 'Yes' => false });
                continue;
            }
            keep.add(new Map<String, Object>{ 'User' => person.get('Id'), 'Yes' => true });
            if (person.get('Old') == true) supers.add(new Map<String, Object>{ 'User' => person.get('Id'), 'Yes' => true });
        }
        List<Object> letIn = new List<Object>();
        for (Map<String, Object> open : KvellMay.records(facts.get('Opens'))) {
            Object how = ((List<Object>) open.get('How'))[0];
            if (how == 'salesforce' || how == 'look') letIn.add(new Map<String, Object>{ 'User' => open.get('User'), 'Location' => open.get('Location'), 'As' => 'letIn' });
        }
        return new Map<String, Object>{ 'Keep' => keep, 'Places' => letIn, 'Supers' => supers, 'One' => true, 'Zone' => 'GMT', 'Name' => 'Center' };
    }

    /**
     * The locations opened from a Kvell file with nothing done there in Kvell since, 20 at most: they can be removed whole until the center is
     * moved over, and not after (FILE-10). A change made in Salesforce's own pages isn't looked for, so it is for the page to say, never to act on.
     */
    public static List<Id> fromFiles() {
        List<Id> found = new List<Id>();
        for (Kvell_Center__c c : [SELECT Id FROM Kvell_Center__c WHERE Id IN (SELECT Center__c FROM Kvell_Change__c WHERE Group__c LIKE 'file:%') WITH SYSTEM_MODE ORDER BY Id LIMIT :FROM_FILES]) {
            if ([SELECT Id FROM Kvell_Change__c WHERE Center__c = :c.Id AND (Group__c = null OR (NOT Group__c LIKE 'file:%')) WITH SYSTEM_MODE LIMIT 1].isEmpty()) found.add(c.Id);
        }
        return found;
    }
}
