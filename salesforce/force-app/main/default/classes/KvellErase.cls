/**
 * Erasing a person's details (docs/protocol/history.md HIST-25 to HIST-31, access.md ACCESS-52 and ACCESS-53,
 * records.md DATA-67, file.md FILE-22; D282, D291), answering as the in-memory door (core/door/memoryDoor.js)
 * does, held to the same shared cases (KvellDoorCasesTest).
 *
 * KvellDoor.apply sends a change { erase, name, seen, location } here, after arriving at the location, inside its
 * savepoint: a refusal or any failure leaves everything as it was (HIST-31). `erase` checks the overseer first
 * (ACCESS-52); the one other way in, `keepErased` (a Kvell file's erased people, FILE-22), can only mark teachers the same
 * change has just made, and empty them. Every check
 * is made, and everything to change is found and counted, before anything is written; what is too much for one
 * save is refused then, never erased in part (HIST-31). The writes are the only ones made past the overseer's own
 * permissions, by one inner class (Eraser), to these fields and no others (ACCESS-53): a teacher's Name, Email__c,
 * Mobile__c, Employee_Number__c, Preferred_Channel__c, Active__c and Erased__c; the text fields of OWNED_TEXT and
 * NAMED_IN; a history entry's Label__c, Records__c and From_File__c (its date and maker never); a support line's
 * Where__c and Detail__c. The center's last ID number is left alone (DATA-67).
 */
public with sharing class KvellErase {
    /** What an erased person is called everywhere (HIST-26). */
    public static final String FORMER = 'Former teacher';
    /** HIST-27: the line the history gains, with no name in it; its group marks the entry no Undo may touch (HIST-28). */
    public static final String LABEL = 'Erased a person\'s details';
    public static final String GROUP_ID = 'erase';
    public static final String NOTHING = 'Nothing was erased.';
    @TestVisible
    private static final String TOO_MUCH = 'This person has too much history for Kvell to erase in one go. ' + NOTHING;
    private static final String REMOVED = '(removed)';
    /** As KvellRequestEmail's SUSPICIOUS_WHERE: the only support lines whose detail holds what came from outside, a sender's address (ACCESS-51). */
    private static final String SUSPICIOUS_WHERE = 'Suspicious mail';
    private static final Integer RECORDS_LENGTH = 131072; // a history entry's Records__c

    // ---------- HIST-31: what one erasure holds, at most ----------

    /** History entries at the location, read (twice: whose records were the person's, then what changes). */
    @TestVisible
    private static Integer MOST_ENTRIES = 10000;
    /** History entries rewritten. */
    @TestVisible
    private static Integer MOST_REWRITTEN = 2000;
    /** Records of any other one kind changed, and of a kind Salesforce can search, read. */
    @TestVisible
    private static Integer MOST_OTHERS = 2000;
    /** Records of one kind whose long text Salesforce can't search (messages, requests, message wording, suspicious-mail lines), read to look in. */
    @TestVisible
    private static Integer MOST_SCANNED = 10000;
    /** Records written in all (Salesforce allows 10,000 in one transaction). */
    @TestVisible
    private static Integer MOST_WRITTEN = 9000;
    /** Rows left unread under Salesforce's 50,000 a transaction, so a run of reads stops in Kvell's words, never in Salesforce's. */
    private static final Integer ROWS_SPARE = 1000;

    // ---------- what is taken out (as memoryDoor's PERSON_FIELDS, OWNED_TEXT, NAMED_IN) ----------

    /** Taken out of the person's own record, there and in the history (DATA-67). */
    private static final List<String> PERSON_FIELDS = new List<String>{ 'Name', 'Email__c', 'Mobile__c', 'Employee_Number__c', 'Preferred_Channel__c' };
    /** HIST-26: what the person's own records hold of them, taken out whole. */
    private static final Map<String, List<String>> OWNED_TEXT = new Map<String, List<String>>{
        'Kvell_Absence__c' => new List<String>{ 'Reason__c' },
        'Kvell_Request__c' => new List<String>{ 'Text__c', 'From__c' },
        'Kvell_Message__c' => new List<String>{ 'Subject__c', 'Body__c', 'Kvell_Text__c', 'Before__c', 'Result__c' }
    };
    /** HIST-30: where else a person's name may be written; on Salesforce, the support log too (HIST-27). */
    private static final Map<String, List<String>> NAMED_IN = new Map<String, List<String>>{
        'Kvell_Message__c' => new List<String>{ 'Subject__c', 'Body__c', 'Kvell_Text__c', 'Before__c', 'Result__c' },
        'Kvell_Message_Template__c' => new List<String>{ 'Subject__c', 'Body__c' },
        'Kvell_Override__c' => new List<String>{ 'Note__c' },
        'Kvell_Program__c' => new List<String>{ 'Name', 'Place__c' },
        'Kvell_Special_Day__c' => new List<String>{ 'Name' },
        'Kvell_Room__c' => new List<String>{ 'Name' },
        'Kvell_Age_Group__c' => new List<String>{ 'Name' },
        'Kvell_Meeting__c' => new List<String>{ 'Label__c' },
        'Kvell_Absence__c' => new List<String>{ 'Reason__c' },
        'Kvell_Request__c' => new List<String>{ 'Text__c', 'From__c', 'Kind__c' },
        'Kvell_Daily_Count__c' => new List<String>{ 'Source__c' },
        'Kvell_Support_Log__c' => new List<String>{ 'Where__c', 'Detail__c' }
    };
    /** The spaces JavaScript's \s and trim() know, so names are split and compared as every keeper does. */
    private static final String SPACE = '[\\t\\n\\u000B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]';
    private static final Pattern ID_IN_ENTRY = Pattern.compile('"id":"([a-zA-Z0-9]{18})"');

    // ---------- the ways in ----------

    /**
     * HIST-25 to HIST-31: the person `change.erase` names, at `location` (where KvellDoor arrived), erased: all or
     * nothing, only by a Kvell overseer, only of someone already inactive with nothing planned from today on (on the
     * location's clock, `zone`), not changed since `seen`, and only with their name typed. Answers { entryId, ids, said }.
     */
    public static Map<String, Object> erase(Id location, Map<String, Object> change, Datetime seen, String zone) {
        if (!KvellAccess.isOverseer()) throw new KvellDoor.RefusalException('Only a Kvell overseer can erase a person\'s details. ' + NOTHING);
        Id personId = KvellLocations.idOf(change.get('erase'));
        if (personId == null || String.valueOf(personId.getSObjectType()) != 'Kvell_Teacher__c') {
            throw new KvellDoor.RefusalException('That person isn\'t here any more. ' + NOTHING);
        }
        Id at = KvellLocations.of(new Set<Id>{ personId }).get(personId); // null for one not there at all
        if (at != null && at != location) {
            throw new KvellDoor.RefusalException('That belongs to another ' + KvellAnswers.word('location', 'location') + '. ' + NOTHING);
        }
        List<Kvell_Teacher__c> found = [
            SELECT Id, Name, Email__c, Mobile__c, Employee_Number__c, Active__c, Inactive_From__c, Erased__c,
                LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
            FROM Kvell_Teacher__c WHERE Id = :personId WITH USER_MODE FOR UPDATE
        ];
        if (found.isEmpty()) throw new KvellDoor.RefusalException('That person isn\'t here any more. ' + NOTHING);
        Kvell_Teacher__c t = found[0];
        if (t.Erased__c) throw new KvellDoor.RefusalException('This person\'s details were already erased. ' + NOTHING);
        if (seen != null && KvellDoor.savedSince(t, seen)) throw new KvellDoor.ChangedSinceException(KvellDoor.changedText(t, t.Name, NOTHING));
        Date today = Date.valueOf(Datetime.now().format('yyyy-MM-dd', zone));
        if (t.Active__c && !(t.Inactive_From__c != null && t.Inactive_From__c <= today)) {
            throw new KvellDoor.RefusalException(t.Name + ' is still active. Make them inactive first. ' + NOTHING);
        }
        String ahead = planned(personId, today);
        if (ahead != '') throw new KvellDoor.RefusalException(t.Name + ' still has ' + ahead + '. Take those off first. ' + NOTHING);
        if (!(change.get('name') instanceof String) || !sameName((String) change.get('name'), t.Name)) {
            throw new KvellDoor.RefusalException('The name typed doesn\'t match. ' + NOTHING);
        }

        // Everything is found and counted first; nothing is written until all of it is.
        Boolean replace = nameIsTheirsAlone(t, location);
        Eraser eraser = new Eraser(location, t, replace);
        eraser.plan();
        // Written all at once from here.
        eraser.write();
        Id entryId = KvellDoor.log(location, LABEL, 'Teachers', 'Removed', GROUP_ID, new List<Map<String, Object>>{
            new Map<String, Object>{ 'o' => 'Kvell_Teacher__c', 'id' => personId, 'op' => 'erase', 'name' => FORMER, 'before' => null, 'after' => null }
        }, null);
        String said = replace ? LABEL + '.'
            : LABEL + '. Their name was left in messages, notes and history lines: '
                + (trimmed(t.Name).contains(' ') ? 'another teacher here has the same name' : 'Kvell can\'t tell a name of one word from other people\'s') + '.';
        return new Map<String, Object>{ 'entryId' => entryId, 'ids' => new Map<String, Object>(), 'said' => said };
    }

    /**
     * FILE-22: the teachers a Kvell file brought in that it holds as erased, kept erased, with no details and no number. Only
     * teachers this admin has just made, unchanged since, with no number, at a
     * location nothing but this file has touched.
     */
    public static void keepErased(Id location, String groupId, Set<Id> teacherIds) {
        if (teacherIds == null || teacherIds.isEmpty()) return;
        Id me = UserInfo.getUserId();
        Integer fresh = 0;
        for (Kvell_Teacher__c t : [
            SELECT Id, Center__c, CreatedById, CreatedDate, LastModifiedDate, Employee_Number__c, Erased__c
            FROM Kvell_Teacher__c WHERE Id IN :teacherIds WITH USER_MODE
        ]) {
            if (t.Center__c == location && t.CreatedById == me && t.CreatedDate == t.LastModifiedDate && t.Employee_Number__c == null && !t.Erased__c) fresh++;
        }
        if (fresh != teacherIds.size() || !KvellDoor.isFile(groupId) || !KvellDoor.onlyFrom(location, groupId)) {
            throw new KvellDoor.RefusalException('That change couldn\'t be made. Nothing was saved.');
        }
        new Eraser().markErased(teacherIds);
    }

    // ---------- the checks (HIST-25) ----------

    /** What is planned for the person from today on, in words ("2 covers from today on and a one-day change"), or ''. */
    private static String planned(Id personId, Date today) {
        Kvell_Teacher__c p = [
            SELECT Id,
                (SELECT Id FROM Covers__r WHERE Date__c >= :today),
                (SELECT Id FROM Stand_Ins__r WHERE Date__c >= :today),
                (SELECT Id FROM Usual_Blocks__r WHERE Effective_Until__c = null OR Effective_Until__c >= :today),
                (SELECT Id FROM Requests__r WHERE Status__c = 'New'),
                (SELECT Id FROM Meetings__r WHERE Effective_Until__c = null OR Effective_Until__c >= :today),
                (SELECT Id FROM Day_Changes__r WHERE Date__c >= :today)
            FROM Kvell_Teacher__c WHERE Id = :personId WITH USER_MODE
        ];
        // Counted in for loops, which read past the first 200 of a kind.
        Integer covers = 0;
        for (Kvell_Cover__c c : p.Covers__r) covers++;
        for (Kvell_Cover__c c : p.Stand_Ins__r) covers++;
        Integer blocks = 0;
        for (Kvell_Usual_Block__c b : p.Usual_Blocks__r) blocks++;
        Integer requests = 0;
        for (Kvell_Request__c r : p.Requests__r) requests++;
        Integer meetings = 0;
        for (Kvell_Meeting__c m : p.Meetings__r) meetings++;
        Integer dayChanges = 0;
        for (Kvell_Day_Change__c d : p.Day_Changes__r) dayChanges++;
        List<String> found = new List<String>();
        counted(found, covers, 'a cover from today on', 'covers from today on');
        counted(found, blocks, 'a usual schedule block', 'usual schedule blocks');
        counted(found, requests, 'an open time-off request', 'open time-off requests');
        counted(found, meetings, 'a meeting place', 'meeting places');
        counted(found, dayChanges, 'a one-day change', 'one-day changes');
        if (found.size() < 2) return String.join(found, '');
        String last = found.remove(found.size() - 1);
        return String.join(found, ', ') + ' and ' + last;
    }

    private static void counted(List<String> found, Integer n, String one, String many) {
        if (n == 1) found.add(one);
        else if (n > 1) found.add(String.valueOf(n) + ' ' + many);
    }

    /** HIST-30: the name is replaced in other text only when it has two words or more and no other teacher here has it. */
    private static Boolean nameIsTheirsAlone(Kvell_Teacher__c t, Id location) {
        List<String> words = wordsOf(t.Name);
        if (words.size() < 2) return false;
        String longest = words[0];
        for (String w : words) if (w.length() > longest.length()) longest = w;
        String pattern = '%' + likeText(longest) + '%';
        Id personId = t.Id;
        for (Kvell_Teacher__c other : [
            SELECT Name FROM Kvell_Teacher__c WHERE Center__c = :location AND Id != :personId AND Name LIKE :pattern WITH USER_MODE
        ]) {
            if (sameName(other.Name, t.Name)) return false;
        }
        return true;
    }

    // ---------- the text taken out (HIST-30), the same in every keeper ----------

    /** `text` as JavaScript's trim() leaves it. */
    private static String trimmed(String text) {
        return text == null ? '' : text.replaceAll('^' + SPACE + '+|' + SPACE + '+$', '');
    }

    /** A name's words, split at any run of spaces. */
    private static List<String> wordsOf(String name) {
        List<String> words = new List<String>();
        String t = trimmed(name);
        if (t.length() == 0) return words;
        for (String w : t.split(SPACE + '+')) if (w.length() > 0) words.add(w);
        return words;
    }

    /** HIST-25: a person's name as it is compared: spaces squeezed, letter case ignored. */
    @TestVisible
    private static Boolean sameName(String a, String b) {
        return trimmed(a).replaceAll(SPACE + '+', ' ').toLowerCase().equals(trimmed(b).replaceAll(SPACE + '+', ' ').toLowerCase());
    }

    /** Text for a LIKE, its wildcards taken as themselves. */
    private static String likeText(String text) {
        return text.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_');
    }

    private static Boolean same(String a, String b) {
        return a == null ? b == null : a.equals(b);
    }

    /**
     * HIST-30: `text` with the person's full name (whole, never inside a longer word, ignoring letter case and any
     * spaces between its words) written "Former teacher", and their email address and mobile, where written whole,
     * "(removed)"; `names` false leaves the name. As memoryDoor's takeOut.
     */
    @TestVisible
    private static String takeOut(String text, String name, String email, String mobile, Boolean names) {
        return new Taker(name, email, mobile, names).apply(text);
    }

    private class Taker {
        private Pattern mail;
        private Pattern phone;
        private Pattern person;

        public Taker(String name, String email, String mobile, Boolean names) {
            String m = trimmed(email);
            if (m.length() > 0) mail = Pattern.compile('(?iu)(?<![\\p{L}\\p{N}._%+@-])' + Pattern.quote(m) + '(?![\\p{L}\\p{N}_%+@-])');
            String p = trimmed(mobile);
            if (p.length() > 0) phone = Pattern.compile('(?iu)(?<![0-9])' + Pattern.quote(p) + '(?![0-9])');
            List<String> words = wordsOf(name);
            if (names && words.size() > 1) {
                List<String> quoted = new List<String>();
                for (String w : words) quoted.add(Pattern.quote(w));
                person = Pattern.compile('(?iu)(?<![\\p{L}\\p{N}])' + String.join(quoted, SPACE + '+') + '(?![\\p{L}\\p{N}])');
            }
        }

        public String apply(String text) {
            if (String.isEmpty(text)) return text;
            String out = text;
            if (mail != null) out = mail.matcher(out).replaceAll(REMOVED);
            if (phone != null) out = phone.matcher(out).replaceAll(REMOVED);
            if (person != null) out = person.matcher(out).replaceAll(FORMER);
            return out;
        }

        /** Whether `text` holds anything apply would take out. */
        public Boolean finds(String text) {
            if (String.isEmpty(text)) return false;
            return (mail != null && mail.matcher(text).find()) || (phone != null && phone.matcher(text).find()) || (person != null && person.matcher(text).find());
        }
    }

    /** Whether a history value changed while it was gone through. */
    private class Flag {
        public Boolean changed = false;
    }

    /**
     * The only code that reads and writes past the overseer's own permissions (ACCESS-53), once every check has passed:
     * it reads what the location holds and writes the fields the class comment lists, and no others.
     */
    private without sharing class Eraser {
        private Id here;
        private Kvell_Teacher__c person;
        private String personText;
        private Taker take;
        private String mail;
        private String p0; // LIKE patterns for text Salesforce can search; every one is used, a spare repeating the first
        private String p1;
        private String p2;
        private String p3;
        private Boolean searching = false; // whether there is anything to search other text for
        /** Object -> the ids of the records that were the person's (HIST-26, HIST-27), as text. */
        private Map<String, Set<String>> owned = new Map<String, Set<String>>{
            'Kvell_Absence__c' => new Set<String>(), 'Kvell_Request__c' => new Set<String>(), 'Kvell_Message__c' => new Set<String>()
        };
        private Set<String> allOwned = new Set<String>();
        private Set<Id> ownedBefore = new Set<Id>(); // found in the history: maybe removed since, or no longer named theirs
        private Map<String, List<SObject>> changes = new Map<String, List<SObject>>(); // short text, held as it will be saved
        private Map<String, Set<Id>> rereadIds = new Map<String, Set<Id>>(); // long text, read again to be saved
        private Set<Id> entries = new Set<Id>();
        private Map<String, Integer> lengths = new Map<String, Integer>();

        public Eraser() {}

        public Eraser(Id location, Kvell_Teacher__c t, Boolean names) {
            here = location;
            person = t;
            personText = String.valueOf(t.Id);
            take = new Taker(t.Name, t.Email__c, t.Mobile__c, names);
            mail = trimmed(t.Email__c).toLowerCase();
            // The first is the person's own id, which no text holds; each of the others is the name, email or mobile, or repeats it.
            p0 = '%' + personText + '%';
            p1 = p0;
            p2 = p0;
            p3 = p0;
            List<String> words = wordsOf(t.Name);
            if (names && words.size() > 1) {
                String longest = words[0];
                for (String w : words) if (w.length() > longest.length()) longest = w;
                p1 = '%' + likeText(longest) + '%';
                searching = true;
            }
            if (mail.length() > 0) {
                p2 = '%' + likeText(trimmed(t.Email__c)) + '%';
                searching = true;
            }
            if (trimmed(t.Mobile__c).length() > 0) {
                p3 = '%' + likeText(trimmed(t.Mobile__c)) + '%';
                searching = true;
            }
        }

        // ---------- finding what changes ----------

        public void plan() {
            ownedInHistory();
            Integer most = MOST_OTHERS + 1;
            Integer mostScanned = MOST_SCANNED + 1;
            Id personId = person.Id;
            Set<Id> fromHistory = ownedBefore;
            for (List<Kvell_Absence__c> chunk : [
                SELECT Id, Teacher__c, Reason__c FROM Kvell_Absence__c
                WHERE Teacher__r.Center__c = :here AND (Teacher__c = :personId OR Id IN :fromHistory OR (Reason__c LIKE :p0 OR Reason__c LIKE :p1 OR Reason__c LIKE :p2 OR Reason__c LIKE :p3)) WITH SYSTEM_MODE LIMIT :most
            ]) look('Kvell_Absence__c', chunk, MOST_OTHERS);
            for (List<Kvell_Request__c> chunk : [
                SELECT Id, Teacher__c, Text__c, From__c, Kind__c FROM Kvell_Request__c WHERE Center__c = :here WITH SYSTEM_MODE LIMIT :mostScanned
            ]) look('Kvell_Request__c', chunk, MOST_SCANNED);
            for (List<Kvell_Message__c> chunk : [
                SELECT Id, Teacher__c, Subject__c, Body__c, Kvell_Text__c, Before__c, Result__c FROM Kvell_Message__c
                WHERE Teacher__r.Center__c = :here WITH SYSTEM_MODE LIMIT :mostScanned
            ]) look('Kvell_Message__c', chunk, MOST_SCANNED);
            if (searching) {
                for (List<Kvell_Message_Template__c> chunk : [
                    SELECT Id, Subject__c, Body__c FROM Kvell_Message_Template__c WHERE Center__c = :here WITH SYSTEM_MODE LIMIT :mostScanned
                ]) look('Kvell_Message_Template__c', chunk, MOST_SCANNED);
                for (List<Kvell_Override__c> chunk : [
                    SELECT Id, Note__c FROM Kvell_Override__c WHERE Room__r.Center__c = :here AND (Note__c LIKE :p0 OR Note__c LIKE :p1 OR Note__c LIKE :p2 OR Note__c LIKE :p3) WITH SYSTEM_MODE LIMIT :most
                ]) look('Kvell_Override__c', chunk, MOST_OTHERS);
                for (List<Kvell_Program__c> chunk : [
                    SELECT Id, Name, Place__c FROM Kvell_Program__c WHERE Center__c = :here AND ((Name LIKE :p0 OR Name LIKE :p1 OR Name LIKE :p2 OR Name LIKE :p3) OR (Place__c LIKE :p0 OR Place__c LIKE :p1 OR Place__c LIKE :p2 OR Place__c LIKE :p3)) WITH SYSTEM_MODE LIMIT :most
                ]) look('Kvell_Program__c', chunk, MOST_OTHERS);
                for (List<Kvell_Special_Day__c> chunk : [
                    SELECT Id, Name FROM Kvell_Special_Day__c WHERE Center__c = :here AND (Name LIKE :p0 OR Name LIKE :p1 OR Name LIKE :p2 OR Name LIKE :p3) WITH SYSTEM_MODE LIMIT :most
                ]) look('Kvell_Special_Day__c', chunk, MOST_OTHERS);
                for (List<Kvell_Room__c> chunk : [
                    SELECT Id, Name FROM Kvell_Room__c WHERE Center__c = :here AND (Name LIKE :p0 OR Name LIKE :p1 OR Name LIKE :p2 OR Name LIKE :p3) WITH SYSTEM_MODE LIMIT :most
                ]) look('Kvell_Room__c', chunk, MOST_OTHERS);
                for (List<Kvell_Age_Group__c> chunk : [
                    SELECT Id, Name FROM Kvell_Age_Group__c WHERE Center__c = :here AND (Name LIKE :p0 OR Name LIKE :p1 OR Name LIKE :p2 OR Name LIKE :p3) WITH SYSTEM_MODE LIMIT :most
                ]) look('Kvell_Age_Group__c', chunk, MOST_OTHERS);
                for (List<Kvell_Meeting__c> chunk : [
                    SELECT Id, Label__c FROM Kvell_Meeting__c WHERE Teacher__r.Center__c = :here AND (Label__c LIKE :p0 OR Label__c LIKE :p1 OR Label__c LIKE :p2 OR Label__c LIKE :p3) WITH SYSTEM_MODE LIMIT :most
                ]) look('Kvell_Meeting__c', chunk, MOST_OTHERS);
                for (List<Kvell_Daily_Count__c> chunk : [
                    SELECT Id, Source__c FROM Kvell_Daily_Count__c WHERE Room__r.Center__c = :here AND (Source__c LIKE :p0 OR Source__c LIKE :p1 OR Source__c LIKE :p2 OR Source__c LIKE :p3) WITH SYSTEM_MODE LIMIT :most
                ]) look('Kvell_Daily_Count__c', chunk, MOST_OTHERS);
                // The support log names no location: its lines are looked through wherever they name the person (HIST-27).
                for (List<Kvell_Support_Log__c> chunk : [
                    SELECT Id, Where__c, Detail__c FROM Kvell_Support_Log__c WHERE (Where__c LIKE :p0 OR Where__c LIKE :p1 OR Where__c LIKE :p2 OR Where__c LIKE :p3) OR Where__c = :SUSPICIOUS_WHERE WITH SYSTEM_MODE LIMIT :mostScanned
                ]) look('Kvell_Support_Log__c', chunk, MOST_SCANNED);
            }
            entriesChanged();
            // What is written, and read again to be written, must fit in what is left of one save.
            Integer reread = entries.size();
            Integer written = 2 + entries.size(); // the person's record and the new entry
            for (List<SObject> rows : changes.values()) written += rows.size();
            for (Set<Id> ids : rereadIds.values()) {
                written += ids.size();
                reread += ids.size();
            }
            if (written > MOST_WRITTEN || Limits.getDmlRows() + written > Limits.getLimitDmlRows()
                || Limits.getQueryRows() + reread + ROWS_SPARE > Limits.getLimitQueryRows()) {
                throw new KvellDoor.RefusalException(TOO_MUCH);
            }
        }

        /** HIST-27: the records of the location's history that were the person's (theirs by Teacher__c before or after), even removed since. */
        private void ownedInHistory() {
            Integer most = MOST_ENTRIES + 1;
            Integer seen = 0;
            for (List<Kvell_Change__c> chunk : [SELECT Id, Records__c FROM Kvell_Change__c WHERE Center__c = :here WITH SYSTEM_MODE LIMIT :most]) {
                seen += chunk.size();
                if (seen > MOST_ENTRIES) throw new KvellDoor.RefusalException(TOO_MUCH);
                guard();
                for (Kvell_Change__c e : chunk) {
                    if (e.Records__c == null || !e.Records__c.contains(personText)) continue;
                    for (Object item : recordsOf(e.Records__c)) {
                        if (!(item instanceof Map<String, Object>)) continue;
                        Map<String, Object> r = (Map<String, Object>) item;
                        String o = String.valueOf(r.get('o'));
                        if (!owned.containsKey(o) || !(theirs(r.get('before')) || theirs(r.get('after')))) continue;
                        Id id = KvellLocations.idOf(r.get('id'));
                        if (id == null) continue;
                        owned.get(o).add(String.valueOf(id));
                        allOwned.add(String.valueOf(id));
                        ownedBefore.add(id);
                    }
                }
            }
        }

        private Boolean theirs(Object values) {
            return values instanceof Map<String, Object> && personText.equals(String.valueOf(((Map<String, Object>) values).get('Teacher__c')));
        }

        /** Records of one kind looked through: what was the person's is taken out whole, their name, email and mobile from the rest. */
        private void look(String o, List<SObject> chunk, Integer most) {
            guard();
            if (!changes.containsKey(o)) {
                changes.put(o, new List<SObject>());
                rereadIds.put(o, new Set<Id>());
                lengths.put(o, 0); // rows read of this kind
            }
            lengths.put(o, lengths.get(o) + chunk.size());
            if (lengths.get(o) > most) throw new KvellDoor.RefusalException(TOO_MUCH);
            Boolean longText = o == 'Kvell_Request__c' || o == 'Kvell_Message__c' || o == 'Kvell_Message_Template__c';
            for (SObject r : chunk) {
                Boolean isOwned = ownedRecord(o, r);
                if (isOwned) {
                    owned.get(o).add(String.valueOf(r.Id));
                    allOwned.add(String.valueOf(r.Id));
                }
                SObject cleaned = cleaned(o, r, isOwned);
                if (cleaned == null) continue;
                if (longText) rereadIds.get(o).add(r.Id);
                else changes.get(o).add(cleaned);
                if (rereadIds.get(o).size() + changes.get(o).size() > MOST_OTHERS) throw new KvellDoor.RefusalException(TOO_MUCH);
            }
        }

        /** HIST-26: one of the person's own records: theirs by Teacher__c, found theirs in the history, or a request from their address. */
        private Boolean ownedRecord(String o, SObject r) {
            if (!owned.containsKey(o)) return false;
            if (r.get('Teacher__c') == person.Id || allOwned.contains(String.valueOf(r.Id))) return true;
            return o == 'Kvell_Request__c' && mail.length() > 0 && r.get('From__c') != null && ((String) r.get('From__c')).toLowerCase().contains(mail);
        }

        /** The record's text as it is to be saved, holding only what changes; null when nothing does. */
        private SObject cleaned(String o, SObject r, Boolean isOwned) {
            SObject out = null;
            List<String> wiped = isOwned ? OWNED_TEXT.get(o) : new List<String>();
            for (String f : NAMED_IN.get(o)) {
                String was = (String) r.get(f);
                String now = wiped.contains(f) ? null : take.apply(was);
                if (same(was, now)) continue;
                if (out == null) out = r.getSObjectType().newSObject(r.Id);
                out.put(f, now == null ? null : KvellText.shorten(now, lengthOf(r, f)));
            }
            return out;
        }

        private Integer lengthOf(SObject r, String f) {
            String key = String.valueOf(r.getSObjectType()) + '.' + f;
            if (!lengths.containsKey(key)) lengths.put(key, r.getSObjectType().getDescribe().fields.getMap().get(f).getDescribe().getLength());
            return lengths.get(key);
        }

        /** HIST-27: which of the location's history entries hold the person's details. */
        private void entriesChanged() {
            Integer most = MOST_ENTRIES + 1;
            for (List<Kvell_Change__c> chunk : [
                SELECT Id, Label__c, From_File__c, Records__c FROM Kvell_Change__c WHERE Center__c = :here WITH SYSTEM_MODE LIMIT :most
            ]) {
                guard();
                for (Kvell_Change__c e : chunk) {
                    if (rewritten(e) == null) continue;
                    entries.add(e.Id);
                    if (entries.size() > MOST_REWRITTEN) throw new KvellDoor.RefusalException(TOO_MUCH);
                }
            }
        }

        /** An entry as it is to be saved, holding only what changes; null when nothing does. Never its date, maker, area, action or group. */
        private Kvell_Change__c rewritten(Kvell_Change__c e) {
            Kvell_Change__c out = new Kvell_Change__c(Id = e.Id);
            Boolean changed = false;
            String label = take.apply(e.Label__c);
            if (!same(label, e.Label__c)) {
                out.Label__c = KvellText.shorten(label, 255);
                changed = true;
            }
            String fromFile = take.apply(e.From_File__c);
            if (!same(fromFile, e.From_File__c)) {
                out.From_File__c = KvellText.shorten(fromFile, 255);
                changed = true;
            }
            if (e.Records__c != null && mayHold(e.Records__c)) {
                Flag f = new Flag();
                List<Object> next = new List<Object>();
                for (Object item : recordsOf(e.Records__c)) next.add(record(item, f));
                if (f.changed) {
                    String text = JSON.serialize(next);
                    if (text.length() > RECORDS_LENGTH) throw new KvellDoor.RefusalException(TOO_MUCH);
                    out.Records__c = text;
                    changed = true;
                }
            }
            return changed ? out : null;
        }

        /** A cheap look first: whether an entry's records may hold anything of the person's, before they are read as JSON. */
        private Boolean mayHold(String text) {
            if (text.contains(personText) || take.finds(text)) return true;
            if (allOwned.isEmpty() || !(text.contains('Kvell_Absence__c') || text.contains('Kvell_Request__c') || text.contains('Kvell_Message__c'))) return false;
            Matcher m = ID_IN_ENTRY.matcher(text);
            while (m.find()) if (allOwned.contains(m.group(1))) return true;
            return false;
        }

        /** One record of an entry: the person's own record's details and their own records' text taken out, then their name, email and mobile from every value. */
        private Object record(Object item, Flag f) {
            if (!(item instanceof Map<String, Object>)) return throughout(item, f);
            Map<String, Object> r = (Map<String, Object>) item;
            String o = String.valueOf(r.get('o'));
            String rid = String.valueOf(r.get('id'));
            Boolean hit = o == 'Kvell_Teacher__c' && personText.equals(rid);
            List<String> wipe = hit ? PERSON_FIELDS : owned.containsKey(o) && owned.get(o).contains(rid) ? OWNED_TEXT.get(o) : new List<String>();
            Map<String, Object> next = new Map<String, Object>(r);
            if (r.containsKey('before')) next.put('before', emptied(r.get('before'), wipe, f));
            if (r.containsKey('after')) next.put('after', emptied(r.get('after'), wipe, f));
            if (hit && !FORMER.equals(r.get('name'))) {
                next.put('name', FORMER);
                f.changed = true;
            }
            return throughout(next, f);
        }

        private Object emptied(Object values, List<String> wipe, Flag f) {
            if (wipe.isEmpty() || !(values instanceof Map<String, Object>)) return values;
            Map<String, Object> was = (Map<String, Object>) values;
            Map<String, Object> out = new Map<String, Object>();
            for (String k : was.keySet()) {
                if (wipe.contains(k) && was.get(k) != null) {
                    out.put(k, null);
                    f.changed = true;
                } else {
                    out.put(k, was.get(k));
                }
            }
            return out;
        }

        /** `value` with the name, email and mobile taken out of every text in it, at any depth (keys are never text anyone typed). */
        private Object throughout(Object value, Flag f) {
            if (value instanceof String) {
                String now = take.apply((String) value);
                if (!now.equals(value)) f.changed = true;
                return now;
            }
            if (value instanceof List<Object>) {
                List<Object> out = new List<Object>();
                for (Object v : (List<Object>) value) out.add(throughout(v, f));
                return out;
            }
            if (value instanceof Map<String, Object>) {
                Map<String, Object> m = (Map<String, Object>) value;
                Map<String, Object> out = new Map<String, Object>();
                for (String k : m.keySet()) out.put(k, throughout(m.get(k), f));
                return out;
            }
            return value;
        }

        private List<Object> recordsOf(String text) {
            Object parsed = String.isBlank(text) ? null : JSON.deserializeUntyped(text);
            return parsed instanceof List<Object> ? (List<Object>) parsed : new List<Object>();
        }

        /** Stops in Kvell's own words well before Salesforce would stop the save. */
        private void guard() {
            if (Limits.getQueryRows() > Limits.getLimitQueryRows() - ROWS_SPARE || Limits.getHeapSize() > Limits.getLimitHeapSize() / 2
                || Limits.getCpuTime() > Limits.getLimitCpuTime() / 2) {
                throw new KvellDoor.RefusalException(TOO_MUCH);
            }
        }

        // ---------- writing it ----------

        public void write() {
            update as system new Kvell_Teacher__c(
                Id = person.Id, Name = FORMER, Email__c = null, Mobile__c = null, Employee_Number__c = null, Preferred_Channel__c = null,
                Erased__c = true
            );
            for (String o : changes.keySet()) {
                List<SObject> rows = changes.get(o);
                if (!rows.isEmpty()) update as system rows;
            }
            Set<Id> requests = idsOf('Kvell_Request__c');
            if (!requests.isEmpty()) {
                for (List<Kvell_Request__c> chunk : [SELECT Id, Teacher__c, Text__c, From__c, Kind__c FROM Kvell_Request__c WHERE Id IN :requests WITH SYSTEM_MODE]) saved('Kvell_Request__c', chunk);
            }
            Set<Id> messages = idsOf('Kvell_Message__c');
            if (!messages.isEmpty()) {
                for (List<Kvell_Message__c> chunk : [
                    SELECT Id, Teacher__c, Subject__c, Body__c, Kvell_Text__c, Before__c, Result__c FROM Kvell_Message__c WHERE Id IN :messages WITH SYSTEM_MODE
                ]) saved('Kvell_Message__c', chunk);
            }
            Set<Id> templates = idsOf('Kvell_Message_Template__c');
            if (!templates.isEmpty()) {
                for (List<Kvell_Message_Template__c> chunk : [SELECT Id, Subject__c, Body__c FROM Kvell_Message_Template__c WHERE Id IN :templates WITH SYSTEM_MODE]) {
                    saved('Kvell_Message_Template__c', chunk);
                }
            }
            if (!entries.isEmpty()) {
                for (List<Kvell_Change__c> chunk : [SELECT Id, Label__c, From_File__c, Records__c FROM Kvell_Change__c WHERE Id IN :entries WITH SYSTEM_MODE]) {
                    List<Kvell_Change__c> rows = new List<Kvell_Change__c>();
                    for (Kvell_Change__c e : chunk) {
                        Kvell_Change__c r = rewritten(e);
                        if (r != null) rows.add(r);
                    }
                    if (!rows.isEmpty()) update as system rows;
                }
            }
        }

        private Set<Id> idsOf(String o) {
            return rereadIds.containsKey(o) ? rereadIds.get(o) : new Set<Id>();
        }

        private void saved(String o, List<SObject> chunk) {
            List<SObject> rows = new List<SObject>();
            for (SObject r : chunk) {
                SObject c = cleaned(o, r, owned.get(o) != null && owned.get(o).contains(String.valueOf(r.Id)));
                if (c != null) rows.add(c);
            }
            if (!rows.isEmpty()) update as system rows;
        }

        /** FILE-22: teachers a Kvell file holds as erased, kept so. */
        public void markErased(Set<Id> teacherIds) {
            List<Kvell_Teacher__c> rows = new List<Kvell_Teacher__c>();
            // Counted in past weeks only by a date they left on; active with no such date is not kept active.
            for (Kvell_Teacher__c t : [SELECT Id, Active__c, Inactive_From__c FROM Kvell_Teacher__c WHERE Id IN :teacherIds WITH SYSTEM_MODE]) {
                rows.add(new Kvell_Teacher__c(Id = t.Id, Name = FORMER, Email__c = null, Mobile__c = null, Employee_Number__c = null, Preferred_Channel__c = null, Active__c = t.Active__c == true && t.Inactive_From__c != null, Erased__c = true));
            }
            update as system rows;
        }
    }
}
