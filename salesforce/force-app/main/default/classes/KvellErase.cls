/**
 * Erasing a person's details (docs/protocol/history.md HIST-25 to HIST-33, access.md ACCESS-52 and ACCESS-53,
 * records.md DATA-67, file.md FILE-22; D282, D291), answering as the in-memory door (core/door/memoryDoor.js, its
 * erase, lookFor and takeOut) does, held to the same shared cases (KvellDoorCasesTest).
 *
 * KvellDoor.apply sends a change { erase, name, seen, location } here, after arriving at the location, inside its
 * savepoint: a refusal or any failure leaves everything as it was (HIST-31). `erase` checks the overseer first
 * (ACCESS-52); the one other way in, `keepErased` (a Kvell file's erased people, FILE-22), can only mark teachers the same
 * change has just made, and empty them. The person's row is locked (FOR UPDATE) before anything is checked, and what is
 * planned for them is checked again just before the first write; every change that adds or changes something for a
 * teacher locks that teacher's row first and reads whether they are erased after it (KvellDoor.forNobodyErased), so an
 * add racing an erasure either lands first and stops the erasure, or waits and is refused.
 *
 * What is taken out (as memoryDoor): the person's own record's fields and their own records' text by field name; their
 * names, addresses and mobiles from the listed text fields only (NAMED_IN, and the support log's place and detail),
 * matched by hand, code point by code point (Apex has no lookbehind): whole words, case folded simply, any spaces between
 * words, apostrophes alike, never NFC. A history entry's Records__c is parsed (JSON.deserializeUntyped), its values changed
 * in place by field name for that record's kind, and serialized again; a quick look on the stored text only decides
 * whether to parse, and can only ever look too widely (HIST-33): it tests pieces of what is looked for that no escape,
 * line break or case folding can hide (letters a to z but k and s, and digits), never the matching itself.
 *
 * The writes are the only ones made past the overseer's own permissions, by one inner class (Eraser), to these fields
 * and no others (ACCESS-53): a teacher's Name, Email__c, Mobile__c, Employee_Number__c, Preferred_Channel__c, Active__c
 * and Erased__c; the text fields of OWNED_TEXT and NAMED_IN; a message's Status__c (Discarded, HIST-26); a history entry's
 * Label__c, Records__c and From_File__c (its date and maker never); a support line's Where__c and Detail__c. The center's
 * last ID number is left alone (DATA-67).
 *
 * Sizes on Salesforce (HIST-31). Arithmetic from the governor limits, NOT measured in an org:
 * - Rows (50,000 a transaction): the location's history is read twice, oldest first, 200 entries at a time (first for
 *   the teachers' earlier names, addresses and mobiles and whose removed records were the person's, then to rewrite),
 *   so at most MOST_ENTRIES = 20,000 entries (40,000 rows). 1,000 rows are kept spare for the door's own reads and its
 *   log; every other read (teachers, rooms, programs, age groups, the person's and others' records that may name them,
 *   the support log) gets what is left, at most 9,000 rows, its LIMIT set to that, and over it the erasure is refused.
 * - Heap (6 MB): only one chunk of 200 entries is held at a time (about 0.8 MB at a typical 2 KB an entry), with what
 *   the first read learned (teachers' details, at most MOST_FOLLOWED = 5,000 followed records, about 0.75 MB), the
 *   changed records outside the history (at most 2,000 of a kind) and at most 200 rewritten entries before they are
 *   saved. After every chunk, past 70% of the heap the erasure stops in Kvell's words.
 * - CPU (10 s): the quick look is native string work (about 0.05 to 0.1 ms an entry a read); only entries it can't
 *   rule out are parsed (about 0.3 to 1 ms each) and matched by hand; 20,000 entries are estimated at 3 to 6 s. After
 *   every chunk, past 70% of the CPU time it stops in Kvell's words.
 * - Queries (100): KvellErase makes the same number whatever the size of the history (a SOQL for loop counts once):
 *   where the person is (1), the person locked (1), what is planned, twice (1 and 6 subqueries, which count too: 14),
 *   the two history reads (2), other teachers, rooms, programs and age groups (4), absences, requests and messages (3):
 *   25; when anything is looked for in other text, message wording, notes, special days, meetings, daily counts,
 *   calendar events, the center and the support log as well (8): 33. With the door's own (where the change is, who may
 *   open it, the overseer, the log; under 10) about 40 for the erase change of any shared case, well under 100. Counted
 *   from the code, not from a run.
 * - Writes: at most MOST_REWRITTEN = 2,000 entries rewritten, MOST_OTHERS = 2,000 records of any other kind changed,
 *   MOST_WRITTEN = 9,000 rows in all (Salesforce allows 10,000), in at most about 25 saves.
 * Over any of these, or when heap, CPU or rows would run out, it refuses (TOO_MUCH) and KvellDoor rolls back everything,
 * so nothing is erased.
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
    /** HIST-32: what an address or a mobile taken out of text is written as. */
    @TestVisible
    private static final String REMOVED = '(removed)';
    /** As KvellRequestEmail's SUSPICIOUS_WHERE: the only support lines whose detail holds what came from outside, a sender's address (ACCESS-51). */
    private static final String SUSPICIOUS_WHERE = 'Suspicious mail';
    private static final Integer RECORDS_LENGTH = 131072; // a history entry's Records__c

    // ---------- HIST-31: what one erasure holds, at most (the arithmetic is in the class comment) ----------

    /** History entries at the location (each read twice). */
    @TestVisible
    private static Integer MOST_ENTRIES = 20000;
    /** History entries rewritten. */
    @TestVisible
    private static Integer MOST_REWRITTEN = 2000;
    /** Records of any other one kind changed. */
    @TestVisible
    private static Integer MOST_OTHERS = 2000;
    /** Records of the person's kinds followed through the history, to tell whose a removed one was. */
    @TestVisible
    private static Integer MOST_FOLLOWED = 5000;
    /** Records written in all (Salesforce allows 10,000 in one transaction). */
    @TestVisible
    private static Integer MOST_WRITTEN = 9000;
    /** Rows left unread under Salesforce's 50,000 a transaction, so a run of reads stops in Kvell's words, never in Salesforce's. */
    private static final Integer ROWS_SPARE = 1000;
    /** Tenths of the heap and of the CPU time an erasure may use before it stops in Kvell's words. */
    private static final Integer SHARE_TENTHS = 7;
    /** Rewritten history entries saved together. */
    private static final Integer AT_ONCE = 200;

    // ---------- what is taken out (as memoryDoor's PERSON_FIELDS, OWNED_TEXT, NAMED_IN) ----------

    /** Taken out of the person's own record, there and in the history (DATA-67). */
    private static final List<String> PERSON_FIELDS = new List<String>{ 'Name', 'Email__c', 'Mobile__c', 'Employee_Number__c', 'Preferred_Channel__c' };
    /** HIST-26: what the person's own records hold of them, taken out whole, by field name (never by searching text). */
    private static final Map<String, List<String>> OWNED_TEXT = new Map<String, List<String>>{
        'Kvell_Absence__c' => new List<String>{ 'Reason__c' },
        'Kvell_Request__c' => new List<String>{ 'Text__c', 'From__c' },
        'Kvell_Message__c' => new List<String>{ 'Subject__c', 'Body__c', 'Kvell_Text__c', 'Before__c', 'Result__c' }
    };
    /** HIST-30: the only fields, record by record, where a person's name, address or mobile is looked for. */
    private static final Map<String, List<String>> NAMED_IN = new Map<String, List<String>>{
        'Kvell_Message__c' => new List<String>{ 'Subject__c', 'Body__c', 'Kvell_Text__c', 'Before__c', 'Result__c' },
        'Kvell_Message_Template__c' => new List<String>{ 'Name', 'Subject__c', 'Body__c' },
        'Kvell_Override__c' => new List<String>{ 'Note__c' },
        'Kvell_Program__c' => new List<String>{ 'Name', 'Place__c' },
        'Kvell_Special_Day__c' => new List<String>{ 'Name', 'From_Calendar__c' },
        'Kvell_Room__c' => new List<String>{ 'Name' },
        'Kvell_Age_Group__c' => new List<String>{ 'Name' },
        'Kvell_Meeting__c' => new List<String>{ 'Label__c' },
        'Kvell_Absence__c' => new List<String>{ 'Reason__c' },
        'Kvell_Request__c' => new List<String>{ 'Text__c', 'From__c', 'Kind__c' },
        'Kvell_Daily_Count__c' => new List<String>{ 'Source__c' },
        'Kvell_Calendar_Event__c' => new List<String>{ 'Name' },
        'Kvell_Center__c' => new List<String>{ 'Center_Contact__c' }
    };
    /** HIST-27: on Salesforce the support log is cleaned the same way, of its place and its detail (never in the history). */
    private static final List<String> SUPPORT_FIELDS = new List<String>{ 'Where__c', 'Detail__c' };
    private static final List<String> NO_FIELDS = new List<String>();

    // ---------- the characters (as memoryDoor's SPACE, APOSTROPHES, wordy, addressy) ----------

    /** The spaces trimmed from either end and between a name's words, as memoryDoor's SPACE (no U+FEFF). */
    private static final Set<Integer> SPACES = new Set<Integer>{
        9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288
    };
    /** JavaScript's trim() and \s (SPACES and U+FEFF), for the name typed (sameName). */
    private static final Set<Integer> JS_SPACES = new Set<Integer>{
        9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
    };
    /** HIST-30: the apostrophes that count alike: straight ('), and curly (U+2018, U+2019). */
    private static final Set<Integer> APOSTROPHES = new Set<Integer>{ 39, 8216, 8217 };
    private static final Integer HYPHEN = 45;
    private static final Integer FULL_STOP = 46;
    /** A letter, a digit or a mark: what makes a word longer (HIST-30). */
    private static final Pattern WORDY_CLASS = Pattern.compile('[\\p{L}\\p{N}\\p{M}]');
    /** A decimal digit of any script (HIST-32). */
    private static final Pattern DIGIT_CLASS = Pattern.compile('\\p{Nd}');
    /** An address character: joined to an address it makes a longer one (HIST-32). */
    private static final Pattern ADDRESS_CLASS = Pattern.compile('[\\p{L}\\p{N}._%+@-]');
    /** Where a sender's address is written inside <...> (HIST-26). */
    private static final Pattern INSIDE_BRACKETS = Pattern.compile('<([^<>]*)>');
    /** A record's id in a stored history entry, as Apex's JSON.serialize writes it (a quick look only). */
    private static final Pattern ID_IN_ENTRY = Pattern.compile('"id":"([^"]*)"');
    /**
     * Simple case folding where it differs from lower case (Unicode CaseFolding.txt, C and S), so two letters match as
     * JavaScript's /iu does: the micro sign, long s, Greek letter variants, Cyrillic small rounded letters, and others.
     */
    private static final Map<Integer, Integer> FOLD_TO = new Map<Integer, Integer>{
        181 => 956, 383 => 115, 837 => 953, 962 => 963, 976 => 946, 977 => 952, 981 => 966, 982 => 960, 1008 => 954,
        1009 => 961, 1013 => 949, 7835 => 7777, 8126 => 953, 7296 => 1074, 7297 => 1076, 7298 => 1086, 7299 => 1089,
        7300 => 1090, 7301 => 1090, 7302 => 1098, 7303 => 1123, 7304 => 42571
    };
    /** Capital I with a dot folds to itself (its lower case is two characters). */
    private static final Integer DOTTED_I = 304;

    private static Map<Integer, String> foldedOf = new Map<Integer, String>();
    private static Map<Integer, Boolean> wordyOf = new Map<Integer, Boolean>();
    private static Map<Integer, Boolean> digitOf = new Map<Integer, Boolean>();
    private static Map<Integer, Boolean> addressyOf = new Map<Integer, Boolean>();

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
        // Locked first (no ORDER BY with FOR UPDATE): a change for them waits until this one is done, then sees them erased.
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
        nothingPlanned(t, today);
        if (!(change.get('name') instanceof String) || !sameName((String) change.get('name'), t.Name)) {
            throw new KvellDoor.RefusalException('The name typed doesn\'t match. ' + NOTHING);
        }

        // Everything outside the history is found and worked out first; nothing is written until all of it is.
        Eraser eraser = new Eraser(location, t);
        eraser.plan();
        // Checked again with the row still locked, just before the first write (HIST-25).
        nothingPlanned(t, today);
        // Written from here: the history as it is read the second time, then the records outside it and the person.
        eraser.write();
        Id entryId = KvellDoor.log(location, LABEL, 'Teachers', 'Removed', GROUP_ID, new List<Map<String, Object>>{
            new Map<String, Object>{ 'o' => 'Kvell_Teacher__c', 'id' => personId, 'op' => 'erase', 'name' => FORMER, 'before' => null, 'after' => null }
        }, null);
        String left = eraser.left();
        String said = left == '' ? LABEL + '.' : LABEL + '. Their name was left in messages, notes and history lines: ' + left + '.';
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

    /** Refused, in words, when anything is planned for the person from today on. */
    @TestVisible
    private static void nothingPlanned(Kvell_Teacher__c t, Date today) {
        String ahead = planned(t.Id, today);
        if (ahead != '') throw new KvellDoor.RefusalException(t.Name + ' still has ' + ahead + '. Take those off first. ' + NOTHING);
    }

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

    // ---------- text, as every keeper reads it ----------

    /** `text` without the characters of `spaces` at either end ('' for none). */
    private static String trimmed(String text, Set<Integer> spaces) {
        if (text == null) return '';
        Integer head = 0;
        Integer tail = text.length();
        while (head < tail && spaces.contains(text.charAt(head))) head++;
        while (tail > head && spaces.contains(text.charAt(tail - 1))) tail--;
        return text.substring(head, tail);
    }

    /** As memoryDoor's numberText: text with SPACES at either end left out. */
    private static String numberText(String text) {
        return trimmed(text, SPACES);
    }

    /** A value of a history record as memoryDoor's heldBy keeps it: text or a number, trimmed; null for anything else or blank. */
    private static String heldText(Object value) {
        String text = value instanceof String ? (String) value
            : value instanceof Decimal || value instanceof Integer || value instanceof Long || value instanceof Double ? String.valueOf(value) : null;
        if (text == null) return null;
        text = numberText(text);
        return text.length() == 0 ? null : text;
    }

    /** Lower case as JavaScript's toLowerCase(), whatever the person's own locale. */
    private static String lower(String text) {
        return text.toLowerCase('en_US');
    }

    /** `text` trimmed and with every run of `spaces` made one space. */
    private static String squeezed(String text, Set<Integer> spaces) {
        String t = trimmed(text, spaces);
        List<Integer> out = new List<Integer>();
        Boolean inSpace = false;
        for (Integer i = 0; i < t.length(); i++) {
            Integer c = t.charAt(i);
            if (spaces.contains(c)) {
                if (!inSpace) out.add(32);
                inSpace = true;
            } else {
                out.add(c);
                inSpace = false;
            }
        }
        return String.fromCharArray(out);
    }

    /** HIST-25: a person's name as it is compared: spaces squeezed, letter case ignored (memoryDoor's sameName). */
    @TestVisible
    private static Boolean sameName(String a, String b) {
        return lower(squeezed(a, JS_SPACES)).equals(lower(squeezed(b, JS_SPACES)));
    }

    // ---------- characters ----------

    /** One code point as text. */
    private static String charOf(Integer cp) {
        if (cp > 65535) {
            Integer rest = cp - 65536;
            return String.fromCharArray(new List<Integer>{ 55296 + rest / 1024, 56320 + Math.mod(rest, 1024) });
        }
        return String.fromCharArray(new List<Integer>{ cp });
    }

    /** The code point at `i`, or -1 past either end (memoryDoor's pointAt). */
    private static Integer pointAt(String text, Integer i) {
        return i >= 0 && i < text.length() ? text.codePointAt(i) : -1;
    }

    /** The code point ending just before `i`, or -1 at the start (memoryDoor's pointBefore). */
    private static Integer pointBefore(String text, Integer i) {
        return i <= 0 || i > text.length() ? -1 : text.codePointBefore(i);
    }

    private static Integer widthOf(Integer cp) {
        return cp > 65535 ? 2 : 1;
    }

    private static Integer asciiLower(Integer c) {
        return c >= 65 && c <= 90 ? c + 32 : c;
    }

    /** A letter's simple case folding, as text (memoized). */
    private static String folded(Integer cp) {
        String key = foldedOf.get(cp);
        if (key == null) {
            Integer target = FOLD_TO.containsKey(cp) ? FOLD_TO.get(cp) : cp;
            key = target == DOTTED_I ? charOf(target) : lower(charOf(target));
            foldedOf.put(cp, key);
        }
        return key;
    }

    /** Two code points that match ignoring letter case, as /iu does. */
    private static Boolean sameLetter(Integer a, Integer b) {
        if (a == b) return true;
        if (a < 128 && b < 128) return asciiLower(a) == asciiLower(b);
        if (a < 0 || b < 0) return false;
        return folded(a).equals(folded(b));
    }

    /** HIST-30: a letter, a digit or a mark (memoryDoor's wordy); -1 (no character) is none. */
    private static Boolean wordy(Integer cp) {
        if (cp < 0) return false;
        if (cp < 128) return (cp >= 48 && cp <= 57) || (cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122);
        Boolean known = wordyOf.get(cp);
        if (known == null) {
            known = WORDY_CLASS.matcher(charOf(cp)).matches();
            wordyOf.put(cp, known);
        }
        return known;
    }

    /** HIST-32: a decimal digit of any script. */
    private static Boolean digit(Integer cp) {
        if (cp < 0) return false;
        if (cp < 128) return cp >= 48 && cp <= 57;
        Boolean known = digitOf.get(cp);
        if (known == null) {
            known = DIGIT_CLASS.matcher(charOf(cp)).matches();
            digitOf.put(cp, known);
        }
        return known;
    }

    /** HIST-32: a letter, a digit or one of . _ % + @ - (memoryDoor's addressy). */
    private static Boolean addressy(Integer cp) {
        if (cp < 0) return false;
        if (cp < 128) return wordy(cp) || cp == 46 || cp == 95 || cp == 37 || cp == 43 || cp == 64 || cp == 45;
        Boolean known = addressyOf.get(cp);
        if (known == null) {
            known = ADDRESS_CLASS.matcher(charOf(cp)).matches();
            addressyOf.put(cp, known);
        }
        return known;
    }

    /** `text` as its code points. */
    private static List<Integer> pointsOf(String text) {
        List<Integer> points = new List<Integer>();
        Integer i = 0;
        while (i < text.length()) {
            Integer c = text.codePointAt(i);
            points.add(c);
            i += widthOf(c);
        }
        return points;
    }

    // ---------- names, addresses and mobiles found (HIST-30, HIST-32), as memoryDoor's ----------

    /** HIST-30: the words of a name, split at any spaces (SPACES), each as its code points (memoryDoor's nameWords). */
    @TestVisible
    private static List<List<Integer>> wordsOf(String name) {
        List<List<Integer>> words = new List<List<Integer>>();
        List<Integer> word = new List<Integer>();
        for (Integer c : pointsOf(numberText(name))) {
            if (SPACES.contains(c)) {
                if (!word.isEmpty()) words.add(word);
                word = new List<Integer>();
            } else {
                word.add(c);
            }
        }
        if (!word.isEmpty()) words.add(word);
        return words;
    }

    /** Where the name of `words` ends when it starts at `start` (its words, any spaces between them), or -1. */
    private static Integer nameEndAt(String text, Integer start, List<List<Integer>> words) {
        Integer at = start;
        Integer n = text.length();
        for (Integer w = 0; w < words.size(); w++) {
            if (w > 0) {
                if (at >= n || !SPACES.contains(text.charAt(at))) return -1;
                while (at < n && SPACES.contains(text.charAt(at))) at++;
            }
            for (Integer c : words[w]) {
                if (at >= n) return -1;
                Integer t = text.codePointAt(at);
                if (APOSTROPHES.contains(c) ? !APOSTROPHES.contains(t) : !sameLetter(t, c)) return -1;
                at += widthOf(t);
            }
        }
        return at;
    }

    /**
     * HIST-30: whether a name found at text[start, finish) stands whole (memoryDoor's standsWhole): no letter, digit or
     * hyphen touches either end, nor an apostrophe that joins it to a letter; "'s" or a bare apostrophe after it is its
     * possessive, and quotes about it don't join.
     */
    private static Boolean standsWhole(String text, Integer start, Integer finish) {
        Integer before = pointBefore(text, start);
        if (wordy(before) || before == HYPHEN) return false;
        if (APOSTROPHES.contains(before) && wordy(pointBefore(text, start - 1))) return false;
        Integer after = pointAt(text, finish);
        if (wordy(after) || after == HYPHEN) return false;
        if (!APOSTROPHES.contains(after) || !wordy(pointAt(text, finish + 1))) return true;
        Integer s = pointAt(text, finish + 1);
        Integer third = pointAt(text, finish + 2);
        return (s == 115 || s == 83) && !wordy(third) && third != HYPHEN;
    }

    /** HIST-30: where the name of `words` stands whole in `text`, as start and end pairs, first to last (memoryDoor's wholeNameAt). */
    private static List<Integer> wholeNameAt(String text, List<List<Integer>> words) {
        List<Integer> found = new List<Integer>();
        if (text == null || words.isEmpty()) return found;
        Integer n = text.length();
        Integer i = 0;
        while (i < n) {
            Integer finish = nameEndAt(text, i, words);
            if (finish >= 0 && standsWhole(text, i, finish)) {
                found.add(i);
                found.add(finish);
                i = finish;
            } else {
                i++; // a whole one may start inside one that wasn't
            }
        }
        return found;
    }

    /** HIST-30: two names are the same name: the one is the other whole, by the same matching (memoryDoor's namesEqual). */
    private static Boolean namesEqual(List<List<Integer>> a, String b) {
        String whole = numberText(b);
        List<Integer> found = wholeNameAt(whole, a);
        for (Integer i = 0; i < found.size(); i += 2) {
            if (found[i] == 0 && found[i + 1] == whole.length()) return true;
        }
        return false;
    }

    /** HIST-32: where `address` (its code points, trimmed) is written whole in `text`, letter case ignored (memoryDoor's addressAt). */
    private static List<Integer> addressAt(String text, List<Integer> address) {
        List<Integer> found = new List<Integer>();
        if (text == null || address.isEmpty()) return found;
        Integer n = text.length();
        Integer i = 0;
        while (i < n) {
            Integer at = i;
            Boolean matched = true;
            for (Integer c : address) {
                if (at >= n) {
                    matched = false;
                    break;
                }
                Integer t = text.codePointAt(at);
                if (!sameLetter(t, c)) {
                    matched = false;
                    break;
                }
                at += widthOf(t);
            }
            if (matched) {
                Integer after = pointAt(text, at);
                Boolean joined = addressy(pointBefore(text, i)) || (after == FULL_STOP ? wordy(pointAt(text, at + 1)) : addressy(after));
                if (!joined) {
                    found.add(i);
                    found.add(at);
                    i = at;
                    continue;
                }
            }
            i++;
        }
        return found;
    }

    /** HIST-32: a mobile is looked for only with 7 digits or more (memoryDoor's mobileUsable). */
    @TestVisible
    private static Boolean mobileUsable(String mobile) {
        Integer digits = 0;
        for (Integer c : pointsOf(numberText(mobile))) if (digit(c)) digits++;
        return digits >= 7;
    }

    /** HIST-32: where `mobile` is written in `text`, exactly as typed, with no digit touching either end (memoryDoor's mobileAt). */
    private static List<Integer> mobileAt(String text, String mobile) {
        List<Integer> found = new List<Integer>();
        String m = numberText(mobile);
        if (text == null || m.length() == 0) return found;
        for (Integer at = text.indexOf(m); at >= 0; at = text.indexOf(m, at + 1)) {
            if (!digit(pointBefore(text, at)) && !digit(pointAt(text, at + m.length()))) {
                found.add(at);
                found.add(at + m.length());
            }
        }
        return found;
    }

    /** HIST-26, HIST-32: the whole address a request came from, in small letters ('' for none; memoryDoor's senderAddress). */
    @TestVisible
    private static String senderAddress(Object sender) {
        String text = sender instanceof String ? numberText((String) sender) : '';
        Matcher m = INSIDE_BRACKETS.matcher(text);
        return lower(numberText(m.find() ? m.group(1) : text));
    }

    /**
     * A piece of what is looked for that every match of it holds, whatever the letter case, the spaces or apostrophes
     * between, or how stored JSON escapes it: its longest run of digits and of letters a to z but k and s (no other
     * character folds to one of those), ignoring case; null when there is none (HIST-33).
     */
    private static String pieceOf(String needle) {
        String best = '';
        List<Integer> run = new List<Integer>();
        for (Integer i = 0; i < needle.length(); i++) {
            Integer c = asciiLower(needle.charAt(i));
            if ((c >= 48 && c <= 57) || (c >= 97 && c <= 122 && c != 107 && c != 115)) {
                run.add(c);
                if (run.size() > best.length()) best = String.fromCharArray(run);
            } else {
                run = new List<Integer>();
            }
        }
        return best.length() == 0 ? null : best;
    }

    /** One of the person's names looked for, with the longer names that hold it (its shields). */
    private class NameLook {
        public List<List<Integer>> words;
        public List<List<List<Integer>>> shields = new List<List<List<Integer>>>();
    }

    /** What an erasure looks for in other text (memoryDoor's lookFor answer). */
    private class Look {
        public List<NameLook> names = new List<NameLook>();
        public List<List<Integer>> addresses = new List<List<Integer>>();
        public Set<String> addressesLower = new Set<String>();
        public List<String> mobiles = new List<String>();
        public String left = '';
        /** The quick look's pieces (pieceOf), one for each thing looked for; `anywhere` when one has none. */
        public List<String> pieces = new List<String>();
        public Boolean anywhere = false;

        public Boolean searching() {
            return !names.isEmpty() || !addresses.isEmpty() || !mobiles.isEmpty();
        }

        public void piece(String needle) {
            String p = pieceOf(needle);
            if (p == null) anywhere = true;
            else pieces.add(p);
        }
    }

    /**
     * HIST-30, HIST-32: the look for a person's names (now first, then earlier, as held), against `theirs` (other teachers'
     * names now and before, and the location's rooms, programs and age groups), their addresses and mobiles, already left
     * without those another teacher has or had. A name is used only with two words or more and no other's; its shields
     * are the longer names of `theirs` that hold it (memoryDoor's lookFor, nameUsable and holds).
     */
    private static Look lookFor(List<String> names, List<String> theirs, List<String> addresses, List<String> mobiles) {
        Look look = new Look();
        for (String name : names) {
            List<List<Integer>> words = wordsOf(name);
            if (words.size() < 2) continue;
            Boolean usable = true;
            for (String o : theirs) {
                if (namesEqual(words, o)) {
                    usable = false;
                    break;
                }
            }
            if (!usable) continue;
            NameLook n = new NameLook();
            n.words = words;
            for (String s : theirs) {
                String whole = numberText(s);
                if (!namesEqual(words, s) && !wholeNameAt(whole, words).isEmpty()) n.shields.add(wordsOf(s));
            }
            look.names.add(n);
            look.piece(numberText(name));
        }
        for (String a : addresses) {
            look.addresses.add(pointsOf(a));
            look.addressesLower.add(lower(a));
            look.piece(a);
        }
        for (String m : mobiles) {
            look.mobiles.add(m);
            look.piece(m);
        }
        return look;
    }

    /** Whether a quick look can't rule out that `text` holds something `look` looks for (HIST-33: too widely, never too narrowly). */
    private static Boolean mayHold(String text, Look look) {
        if (text == null || !look.searching()) return false;
        if (look.anywhere) return true;
        for (String p : look.pieces) if (text.containsIgnoreCase(p)) return true;
        return false;
    }

    /** A place in a text to write over. */
    private class Hit implements Comparable {
        public Integer start;
        public Integer finish;
        public String put;
        public Integer seq;

        public Hit(Integer start, Integer finish, String put, Integer seq) {
            this.start = start;
            this.finish = finish;
            this.put = put;
            this.seq = seq;
        }

        /** First to last; of two starting together, the longer first; else in the order found. */
        public Integer compareTo(Object other) {
            Hit h = (Hit) other;
            if (start != h.start) return start - h.start;
            if (finish != h.finish) return h.finish - finish;
            return seq - h.seq;
        }
    }

    private static void addHits(List<Hit> hits, List<Integer> spans, String put) {
        for (Integer i = 0; i < spans.size(); i += 2) hits.add(new Hit(spans[i], spans[i + 1], put, hits.size()));
    }

    /**
     * HIST-30, HIST-32: `text` with what `look` says is the person's written over, left to right, never inside another's:
     * each of their names where it stands whole and not within one of its shields as "Former teacher"; each address and
     * mobile where written whole as "(removed)" (memoryDoor's takeOut).
     */
    private static String takeOut(String text, Look look) {
        if (String.isEmpty(text)) return text;
        List<Hit> found = new List<Hit>();
        for (NameLook n : look.names) {
            List<Integer> spans = wholeNameAt(text, n.words);
            if (spans.isEmpty()) continue;
            List<Integer> guarded = new List<Integer>();
            for (List<List<Integer>> s : n.shields) guarded.addAll(wholeNameAt(text, s));
            for (Integer i = 0; i < spans.size(); i += 2) {
                Boolean shielded = false;
                for (Integer j = 0; j < guarded.size(); j += 2) {
                    if (spans[i] < guarded[j + 1] && spans[i + 1] > guarded[j]) shielded = true;
                }
                if (!shielded) found.add(new Hit(spans[i], spans[i + 1], FORMER, found.size()));
            }
        }
        for (List<Integer> a : look.addresses) addHits(found, addressAt(text, a), REMOVED);
        for (String m : look.mobiles) addHits(found, mobileAt(text, m), REMOVED);
        if (found.isEmpty()) return text;
        found.sort();
        String out = '';
        Integer at = 0;
        for (Hit h : found) {
            if (h.start < at) continue; // within one already written over
            out += text.substring(at, h.start) + h.put;
            at = h.finish;
        }
        return out + text.substring(at);
    }

    /** `text` as takeOut leaves it, after a quick look that can only look too widely. */
    private static String taken(String text, Look look) {
        return mayHold(text, look) ? takeOut(text, look) : text;
    }

    /**
     * Tests: `text` taken out as an erasure would for a person with `names` (now first), at a location where `theirs` are
     * the other names, with `addresses` and `mobiles` no other teacher has (mobiles of fewer than 7 digits left out).
     */
    @TestVisible
    private static String takeOut(String text, List<String> names, List<String> theirs, List<String> addresses, List<String> mobiles) {
        List<String> usable = new List<String>();
        for (String m : mobiles) if (mobileUsable(m)) usable.add(numberText(m));
        List<String> trimmedAddresses = new List<String>();
        for (String a : addresses) if (numberText(a).length() > 0) trimmedAddresses.add(numberText(a));
        return taken(text, lookFor(names, theirs, trimmedAddresses, usable));
    }

    /** Whether a history value changed while it was gone through. */
    private class Flag {
        public Boolean changed = false;
    }

    /** What a teacher's record held in the history, oldest first (memoryDoor's heldBy without "now"). */
    private class Held {
        public List<String> names = new List<String>();
        public List<String> emails = new List<String>();
        public List<String> mobiles = new List<String>();
    }

    /** HIST-26, HIST-27: what the history last gave a record of the person's kinds (memoryDoor's lastHeld). */
    private class Followed {
        public String o;
        public String teacher;
        public Boolean nobody;
        public String sender;
    }

    /** A record's id as text, 18 characters when it is an Id of 15; null for anything but text. */
    private static String idText(Object value) {
        if (!(value instanceof String)) return null;
        String text = (String) value;
        if (text.length() == 15) {
            try {
                return String.valueOf(Id.valueOf(text));
            } catch (Exception e) {
                return text;
            }
        }
        return text;
    }

    private static Map<String, Object> valuesOf(Object value) {
        return value instanceof Map<String, Object> ? (Map<String, Object>) value : null;
    }

    private static Boolean blank(Object value) {
        return value == null || (value instanceof String && ((String) value).length() == 0);
    }

    /** A history entry's records, read as values. */
    private static List<Object> recordsOf(String text) {
        Object parsed = String.isBlank(text) ? null : JSON.deserializeUntyped(text);
        return parsed instanceof List<Object> ? (List<Object>) parsed : new List<Object>();
    }

    /** Whether the stored text holds an id ("id":"...") that `ids` has (18 or 15 characters): a quick look only. */
    private static Boolean namesOneOf(String text, Set<String> ids) {
        if (ids.isEmpty()) return false;
        Matcher m = ID_IN_ENTRY.matcher(text);
        while (m.find()) {
            String found = m.group(1);
            if (ids.contains(found) || (found.length() > 15 && ids.contains(found.left(15)))) return true;
        }
        return false;
    }

    /** Stops in Kvell's own words well before Salesforce would stop the save (HIST-31). */
    private static void guard() {
        if (Limits.getHeapSize() * 10 > Limits.getLimitHeapSize() * SHARE_TENTHS || Limits.getCpuTime() * 10 > Limits.getLimitCpuTime() * SHARE_TENTHS) {
            throw new KvellDoor.RefusalException(TOO_MUCH);
        }
    }

    private static Boolean same(String a, String b) {
        return a == null ? b == null : a.equals(b);
    }

    /**
     * The only code that reads and writes past the overseer's own permissions (ACCESS-53), once every check has passed:
     * it reads what the location holds and writes the fields the class comment lists, and no others.
     */
    private without sharing class Eraser {
        private Id here;
        private Kvell_Teacher__c person;
        private String p18;
        private String p15;
        private Look look;
        /** History entries read the first time (rows kept for the second read). */
        private Integer entries = 0;
        /** Teacher id -> what their record held in the history. */
        private Map<String, Held> held = new Map<String, Held>();
        /** Record id -> what the history last gave it, for records that were or may be the person's. */
        private Map<String, Followed> followed = new Map<String, Followed>();
        /** Records of the person's kinds that still exist, among those read. */
        private Set<String> live = new Set<String>();
        /** The person's own records (HIST-26), live or removed, by id (18 and 15 characters). */
        private Set<String> owned = new Set<String>();
        private List<Kvell_Teacher__c> others = new List<Kvell_Teacher__c>();
        private List<Kvell_Room__c> rooms = new List<Kvell_Room__c>();
        private List<Kvell_Program__c> programs = new List<Kvell_Program__c>();
        private List<Kvell_Age_Group__c> ageGroups = new List<Kvell_Age_Group__c>();
        /** Object -> its records as they are to be saved, holding only what changes. */
        private Map<String, List<SObject>> changes = new Map<String, List<SObject>>();
        private Map<String, Integer> lengths = new Map<String, Integer>();
        private List<Kvell_Change__c> pending = new List<Kvell_Change__c>();
        private Integer rewritten = 0;
        // The quick look's LIKE patterns for text Salesforce can search; every one is used, a spare repeating the first.
        private String l0;
        private String l1;
        private String l2;
        private String l3;
        private String l4;
        private String l5;

        public Eraser() {}

        public Eraser(Id location, Kvell_Teacher__c t) {
            here = location;
            person = t;
            p18 = String.valueOf(t.Id);
            p15 = p18.left(15);
        }

        public String left() {
            return look.left;
        }

        /** Rows a read may take: what Salesforce leaves, less the spare and the second read of the history. */
        private Integer room() {
            return Math.max(0, Limits.getLimitQueryRows() - Limits.getQueryRows() - ROWS_SPARE - entries);
        }

        /** A read's rows counted: at `most` (room() + 1, its LIMIT), there may be more than one erasure can hold. */
        private void readWithin(Integer read, Integer most) {
            if (read >= most) throw new KvellDoor.RefusalException(TOO_MUCH);
            guard();
        }

        // ---------- finding what changes ----------

        public void plan() {
            learn();
            Id personId = person.Id;
            Integer most = room() + 1;
            Integer read = 0;
            for (List<Kvell_Teacher__c> chunk : [
                SELECT Id, Name, Email__c, Mobile__c FROM Kvell_Teacher__c WHERE Center__c = :here AND Id != :personId WITH SYSTEM_MODE LIMIT :most
            ]) {
                others.addAll(chunk);
                read += chunk.size();
            }
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Room__c> chunk : [SELECT Id, Name FROM Kvell_Room__c WHERE Center__c = :here WITH SYSTEM_MODE LIMIT :most]) {
                rooms.addAll(chunk);
                read += chunk.size();
            }
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Program__c> chunk : [SELECT Id, Name, Place__c FROM Kvell_Program__c WHERE Center__c = :here WITH SYSTEM_MODE LIMIT :most]) {
                programs.addAll(chunk);
                read += chunk.size();
            }
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Age_Group__c> chunk : [SELECT Id, Name FROM Kvell_Age_Group__c WHERE Center__c = :here WITH SYSTEM_MODE LIMIT :most]) {
                ageGroups.addAll(chunk);
                read += chunk.size();
            }
            readWithin(read, most);
            buildLook();
            gather();
            ownedRemoved();
        }

        /**
         * The first read of the location's history, oldest first: every teacher's earlier names, addresses and mobiles
         * (heldBy), and what the history last gave each record of the person's kinds that was or may be theirs (lastHeld).
         */
        private void learn() {
            Integer most = MOST_ENTRIES + 1;
            for (List<Kvell_Change__c> chunk : [
                SELECT Id, Records__c FROM Kvell_Change__c WHERE Center__c = :here WITH SYSTEM_MODE ORDER BY CreatedDate, Id LIMIT :most
            ]) {
                entries += chunk.size();
                if (entries > MOST_ENTRIES) throw new KvellDoor.RefusalException(TOO_MUCH);
                for (Kvell_Change__c e : chunk) learnFrom(e.Records__c);
                guard();
            }
            // The second read must fit too.
            if (Limits.getQueryRows() + entries + ROWS_SPARE > Limits.getLimitQueryRows()) throw new KvellDoor.RefusalException(TOO_MUCH);
        }

        private void learnFrom(String raw) {
            if (String.isBlank(raw)) return;
            Boolean teachers = raw.contains('Kvell_Teacher__c');
            Boolean requests = raw.contains('Kvell_Request__c');
            Boolean doubt = raw.contains('\\u');
            if (!teachers && !requests && !doubt) {
                // Absences and messages matter only when they name the person or a record already followed.
                if (!(raw.contains('Kvell_Absence__c') || raw.contains('Kvell_Message__c'))) return;
                if (!raw.contains(p15) && !namesOneOf(raw, followed.keySet())) return;
            }
            for (Object item : recordsOf(raw)) {
                Map<String, Object> r = valuesOf(item);
                if (r == null) continue;
                String o = r.get('o') instanceof String ? (String) r.get('o') : null;
                String rid = idText(r.get('id'));
                if (o == null || rid == null) continue;
                Map<String, Object> before = valuesOf(r.get('before'));
                Map<String, Object> after = valuesOf(r.get('after'));
                if ('Kvell_Teacher__c'.equals(o)) {
                    heldFrom(rid, before, after);
                    continue;
                }
                if (!OWNED_TEXT.containsKey(o)) continue;
                Map<String, Object> values = after != null && after.containsKey('Teacher__c') ? after
                    : before != null && before.containsKey('Teacher__c') ? before : null;
                if (values == null) continue;
                String teacher = idText(values.get('Teacher__c'));
                Object teacherAfterAll = after != null && after.containsKey('Teacher__c') ? after.get('Teacher__c') : before != null ? before.get('Teacher__c') : null;
                Object sender = after != null && after.containsKey('From__c') ? after.get('From__c') : before != null ? before.get('From__c') : null;
                Boolean nobody = 'Kvell_Request__c'.equals(o) && blank(teacherAfterAll);
                String address = nobody ? senderAddress(sender) : '';
                // Followed from when it is theirs, or a request linked to nobody (theirs or not by its address, known at the end).
                if (!followed.containsKey(rid) && !p18.equals(teacher) && address.length() == 0) continue;
                Followed f = new Followed();
                f.o = o;
                f.teacher = teacher;
                f.nobody = nobody;
                f.sender = address;
                followed.put(rid, f);
                if (followed.size() > MOST_FOLLOWED) throw new KvellDoor.RefusalException(TOO_MUCH);
            }
        }

        /** heldBy: a teacher record's Name, Email__c and Mobile__c before and after, in the history's order. */
        private void heldFrom(String teacherId, Map<String, Object> before, Map<String, Object> after) {
            if (!held.containsKey(teacherId)) held.put(teacherId, new Held());
            Held h = held.get(teacherId);
            addHeld(h.names, before, after, 'Name');
            addHeld(h.emails, before, after, 'Email__c');
            addHeld(h.mobiles, before, after, 'Mobile__c');
        }

        private void addHeld(List<String> values, Map<String, Object> before, Map<String, Object> after, String field) {
            String b = before == null ? null : heldText(before.get(field));
            String a = after == null ? null : heldText(after.get(field));
            if (b != null && !values.contains(b)) values.add(b);
            if (a != null && !values.contains(a)) values.add(a);
        }

        /** heldBy: every value a teacher's record held of `field`: `now` first, then the history's, trimmed, none blank, each once. */
        private List<String> heldBy(Id teacherId, String field, String now) {
            List<String> values = new List<String>();
            String first = heldText(now);
            if (first != null) values.add(first);
            Held h = held.get(String.valueOf(teacherId));
            if (h == null) return values;
            List<String> history = field == 'Name' ? h.names : field == 'Email__c' ? h.emails : h.mobiles;
            for (String v : history) if (!values.contains(v)) values.add(v);
            return values;
        }

        /** lookFor: the person's names, addresses and mobiles to look for, and why their name now isn't (`left`). */
        private void buildLook() {
            List<String> otherNow = new List<String>();
            List<String> otherBefore = new List<String>();
            Set<String> otherAddresses = new Set<String>();
            Set<String> otherMobiles = new Set<String>();
            for (Kvell_Teacher__c o : others) {
                String name = numberText(o.Name);
                if (name.length() > 0) otherNow.add(name);
                otherBefore.addAll(heldBy(o.Id, 'Name', null));
                for (String a : heldBy(o.Id, 'Email__c', o.Email__c)) otherAddresses.add(lower(a));
                otherMobiles.addAll(heldBy(o.Id, 'Mobile__c', o.Mobile__c));
            }
            List<String> places = new List<String>();
            for (Kvell_Room__c r : rooms) if (numberText(r.Name).length() > 0) places.add(numberText(r.Name));
            for (Kvell_Program__c p : programs) if (numberText(p.Name).length() > 0) places.add(numberText(p.Name));
            for (Kvell_Age_Group__c g : ageGroups) if (numberText(g.Name).length() > 0) places.add(numberText(g.Name));
            List<String> theirs = new List<String>(otherNow);
            theirs.addAll(otherBefore);
            theirs.addAll(places);
            List<String> addresses = new List<String>();
            for (String a : heldBy(person.Id, 'Email__c', person.Email__c)) if (!otherAddresses.contains(lower(a))) addresses.add(a);
            List<String> mobiles = new List<String>();
            for (String m : heldBy(person.Id, 'Mobile__c', person.Mobile__c)) if (mobileUsable(m) && !otherMobiles.contains(m)) mobiles.add(m);
            look = lookFor(heldBy(person.Id, 'Name', person.Name), theirs, addresses, mobiles);
            look.left = leftBecause(numberText(person.Name), otherNow, otherBefore, places);
            // LIKE patterns: a piece of each thing looked for (LIKE ignores letter case), '%' for any text when there are
            // more than six or one has no piece, and when nothing is looked for, the person's own id, which no text holds.
            List<String> likes = new List<String>();
            if (!look.searching()) likes.add('%' + p18 + '%');
            else if (look.anywhere || look.pieces.size() > 6) likes.add('%');
            else for (String p : look.pieces) likes.add('%' + p + '%');
            while (likes.size() < 6) likes.add(likes[0]);
            l0 = likes[0];
            l1 = likes[1];
            l2 = likes[2];
            l3 = likes[3];
            l4 = likes[4];
            l5 = likes[5];
        }

        /** HIST-30: why a person's name isn't looked for, in the answer's words, or '' when it is (memoryDoor's nameLeftBecause). */
        private String leftBecause(String name, List<String> otherNow, List<String> otherBefore, List<String> places) {
            List<List<Integer>> words = wordsOf(name);
            if (words.size() < 2) return 'Kvell can\'t tell a name of one word from other people\'s';
            for (String o : otherNow) if (namesEqual(words, o)) return 'another teacher here has the same name';
            for (String o : otherBefore) if (namesEqual(words, o)) return 'another teacher here had the same name';
            for (String p : places) if (namesEqual(words, p)) return 'a room, program or age group here has the same name';
            return '';
        }

        private Set<Id> followedOf(String o) {
            Set<Id> ids = new Set<Id>();
            for (String rid : followed.keySet()) {
                if (followed.get(rid).o != o) continue;
                try {
                    ids.add(Id.valueOf(rid));
                } catch (Exception e) {
                    continue; // never a record: taken as removed
                }
            }
            return ids;
        }

        /** The records outside the history that change: the person's own, and those whose listed text names them. */
        private void gather() {
            Id personId = person.Id;
            Boolean searching = look.searching();
            // Every teacher here when text is searched, so all their messages and requests are read; else none.
            Set<Id> scanned = new Set<Id>();
            if (searching) {
                scanned.add(personId);
                for (Kvell_Teacher__c o : others) scanned.add(o.Id);
            }
            Set<Id> followedAbsences = followedOf('Kvell_Absence__c');
            Set<Id> followedRequests = followedOf('Kvell_Request__c');
            Set<Id> followedMessages = followedOf('Kvell_Message__c');
            Integer most = room() + 1;
            Integer read = 0;
            for (List<Kvell_Absence__c> chunk : [
                SELECT Id, Teacher__c, Reason__c FROM Kvell_Absence__c
                WHERE Teacher__r.Center__c = :here AND (Teacher__c = :personId OR Id IN :followedAbsences
                    OR Reason__c LIKE :l0 OR Reason__c LIKE :l1 OR Reason__c LIKE :l2 OR Reason__c LIKE :l3 OR Reason__c LIKE :l4 OR Reason__c LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Absence__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Request__c> chunk : [
                SELECT Id, Teacher__c, Text__c, From__c, Kind__c FROM Kvell_Request__c
                WHERE Center__c = :here AND (Teacher__c = :personId OR Teacher__c = null OR Id IN :followedRequests OR Teacher__c IN :scanned)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Request__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Message__c> chunk : [
                SELECT Id, Teacher__c, Status__c, Subject__c, Body__c, Kvell_Text__c, Before__c, Result__c FROM Kvell_Message__c
                WHERE Teacher__r.Center__c = :here AND (Teacher__c = :personId OR Id IN :followedMessages OR Teacher__c IN :scanned)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Message__c', chunk);
            readWithin(read, most);
            if (!searching) return;
            through('Kvell_Room__c', rooms);
            through('Kvell_Program__c', programs);
            through('Kvell_Age_Group__c', ageGroups);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Message_Template__c> chunk : [
                SELECT Id, Name, Subject__c, Body__c FROM Kvell_Message_Template__c WHERE Center__c = :here WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Message_Template__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Override__c> chunk : [
                SELECT Id, Note__c FROM Kvell_Override__c
                WHERE Room__r.Center__c = :here AND (Note__c LIKE :l0 OR Note__c LIKE :l1 OR Note__c LIKE :l2 OR Note__c LIKE :l3 OR Note__c LIKE :l4 OR Note__c LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Override__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Special_Day__c> chunk : [
                SELECT Id, Name, From_Calendar__c FROM Kvell_Special_Day__c
                WHERE Center__c = :here AND (Name LIKE :l0 OR Name LIKE :l1 OR Name LIKE :l2 OR Name LIKE :l3 OR Name LIKE :l4 OR Name LIKE :l5
                    OR From_Calendar__c LIKE :l0 OR From_Calendar__c LIKE :l1 OR From_Calendar__c LIKE :l2 OR From_Calendar__c LIKE :l3
                    OR From_Calendar__c LIKE :l4 OR From_Calendar__c LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Special_Day__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Meeting__c> chunk : [
                SELECT Id, Label__c FROM Kvell_Meeting__c
                WHERE Teacher__r.Center__c = :here AND (Label__c LIKE :l0 OR Label__c LIKE :l1 OR Label__c LIKE :l2 OR Label__c LIKE :l3 OR Label__c LIKE :l4 OR Label__c LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Meeting__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Daily_Count__c> chunk : [
                SELECT Id, Source__c FROM Kvell_Daily_Count__c
                WHERE Room__r.Center__c = :here AND (Source__c LIKE :l0 OR Source__c LIKE :l1 OR Source__c LIKE :l2 OR Source__c LIKE :l3 OR Source__c LIKE :l4 OR Source__c LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Daily_Count__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Calendar_Event__c> chunk : [
                SELECT Id, Name FROM Kvell_Calendar_Event__c
                WHERE Center__c = :here AND (Name LIKE :l0 OR Name LIKE :l1 OR Name LIKE :l2 OR Name LIKE :l3 OR Name LIKE :l4 OR Name LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Calendar_Event__c', chunk);
            readWithin(read, most);
            through('Kvell_Center__c', [SELECT Id, Center_Contact__c FROM Kvell_Center__c WHERE Id = :here WITH SYSTEM_MODE]);
            // The support log names no location: its lines are looked through wherever their place may name the person,
            // and every line of suspicious mail, whose detail holds a sender's address (HIST-27).
            most = room() + 1;
            read = 0;
            for (List<Kvell_Support_Log__c> chunk : [
                SELECT Id, Where__c, Detail__c FROM Kvell_Support_Log__c
                WHERE Where__c LIKE :l0 OR Where__c LIKE :l1 OR Where__c LIKE :l2 OR Where__c LIKE :l3 OR Where__c LIKE :l4 OR Where__c LIKE :l5
                    OR Where__c = :SUSPICIOUS_WHERE
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Support_Log__c', chunk);
            readWithin(read, most);
        }

        /** Records of one kind gone through: what was the person's is taken out whole, their name, address and mobile from the rest. Answers how many. */
        private Integer through(String o, List<SObject> chunk) {
            if (!changes.containsKey(o)) changes.put(o, new List<SObject>());
            for (SObject r : chunk) {
                Boolean mine = theirsNow(o, r);
                if (OWNED_TEXT.containsKey(o)) live.add(String.valueOf(r.Id));
                if (mine) own(String.valueOf(r.Id));
                SObject c = cleaned(o, r, mine);
                if (c == null) continue;
                changes.get(o).add(c);
                if (changes.get(o).size() > MOST_OTHERS) throw new KvellDoor.RefusalException(TOO_MUCH);
            }
            guard();
            return chunk.size();
        }

        private void own(String rid) {
            owned.add(rid);
            owned.add(rid.left(15));
        }

        /** HIST-26: a record is the person's by what it names now: their teacher, or a request linked to nobody from one of their addresses. */
        private Boolean theirsNow(String o, SObject r) {
            if (!OWNED_TEXT.containsKey(o)) return false;
            if (r.get('Teacher__c') == person.Id) return true;
            return o == 'Kvell_Request__c' && r.get('Teacher__c') == null && look.addressesLower.contains(senderAddress(r.get('From__c')));
        }

        /** The record's text as it is to be saved, holding only what changes; null when nothing does. */
        private SObject cleaned(String o, SObject r, Boolean mine) {
            SObject out = null;
            List<String> wipe = mine ? OWNED_TEXT.get(o) : NO_FIELDS;
            for (String f : wipe) {
                if (r.get(f) == null) continue;
                if (out == null) out = r.getSObjectType().newSObject(r.Id);
                out.put(f, null);
            }
            // HIST-26: a message to them not yet sent is set aside, so nothing of theirs waits in "To send".
            if (mine && o == 'Kvell_Message__c') {
                String status = (String) r.get('Status__c');
                if (!'Sent'.equals(status) && !'Discarded'.equals(status)) {
                    if (out == null) out = r.getSObjectType().newSObject(r.Id);
                    out.put('Status__c', 'Discarded');
                }
            }
            for (String f : o == 'Kvell_Support_Log__c' ? SUPPORT_FIELDS : NAMED_IN.get(o)) {
                if (wipe.contains(f)) continue;
                String was = (String) r.get(f);
                String now = taken(was, look);
                if (same(was, now)) continue;
                if (out == null) out = r.getSObjectType().newSObject(r.Id);
                out.put(f, KvellText.shorten(now, lengthOf(r, f)));
            }
            return out;
        }

        private Integer lengthOf(SObject r, String f) {
            String key = String.valueOf(r.getSObjectType()) + '.' + f;
            if (!lengths.containsKey(key)) lengths.put(key, r.getSObjectType().getDescribe().fields.getMap().get(f).getDescribe().getLength());
            return lengths.get(key);
        }

        /** HIST-26, HIST-27: a removed record is the person's when the last teacher its history gave it was them, or it was then a request from their address. */
        private void ownedRemoved() {
            for (String rid : followed.keySet()) {
                if (live.contains(rid)) continue; // one that still exists is theirs by what it names now
                Followed f = followed.get(rid);
                if (p18.equals(f.teacher) || (f.o == 'Kvell_Request__c' && f.nobody && look.addressesLower.contains(f.sender))) own(rid);
            }
        }

        // ---------- writing it ----------

        public void write() {
            rewriteHistory();
            Integer written = 2; // the person's record and the new entry, and the records outside the history
            for (List<SObject> rows : changes.values()) written += rows.size();
            if (rewritten + written > MOST_WRITTEN || Limits.getDmlRows() + written > Limits.getLimitDmlRows()) throw new KvellDoor.RefusalException(TOO_MUCH);
            guard();
            update as system new Kvell_Teacher__c(
                Id = person.Id, Name = FORMER, Email__c = null, Mobile__c = null, Employee_Number__c = null, Preferred_Channel__c = null,
                Erased__c = true
            );
            for (String o : changes.keySet()) {
                List<SObject> rows = changes.get(o);
                if (!rows.isEmpty()) update as system rows;
            }
        }

        /** HIST-27: the second read of the location's history, oldest first, each entry that changes rewritten and saved 200 at a time. */
        private void rewriteHistory() {
            // As many as the first read found, and any added since, while rows are left (one more tells there are more).
            Integer cap = Math.max(0, Math.min(MOST_ENTRIES, Limits.getLimitQueryRows() - Limits.getQueryRows() - ROWS_SPARE));
            Integer most = cap + 1;
            Integer read = 0;
            for (List<Kvell_Change__c> chunk : [
                SELECT Id, Label__c, From_File__c, Records__c FROM Kvell_Change__c WHERE Center__c = :here WITH SYSTEM_MODE ORDER BY CreatedDate, Id LIMIT :most
            ]) {
                read += chunk.size();
                if (read > cap) throw new KvellDoor.RefusalException(TOO_MUCH);
                for (Kvell_Change__c e : chunk) {
                    Kvell_Change__c r = rewrittenEntry(e);
                    if (r == null) continue;
                    pending.add(r);
                    rewritten++;
                    if (rewritten > MOST_REWRITTEN) throw new KvellDoor.RefusalException(TOO_MUCH);
                    if (pending.size() >= AT_ONCE) flush();
                }
                guard();
            }
            flush();
        }

        private void flush() {
            if (pending.isEmpty()) return;
            update as system pending;
            pending = new List<Kvell_Change__c>();
        }

        /** An entry as it is to be saved, holding only what changes; null when nothing does. Never its date, maker, area, action or group. */
        private Kvell_Change__c rewrittenEntry(Kvell_Change__c e) {
            Kvell_Change__c out = null;
            String label = taken(e.Label__c, look);
            if (!same(label, e.Label__c)) {
                out = new Kvell_Change__c(Id = e.Id);
                out.Label__c = KvellText.shorten(label, 255);
            }
            String fromFile = taken(e.From_File__c, look);
            if (!same(fromFile, e.From_File__c)) {
                if (out == null) out = new Kvell_Change__c(Id = e.Id);
                out.From_File__c = KvellText.shorten(fromFile, 255);
            }
            if (e.Records__c != null && mayChange(e.Records__c)) {
                List<Object> items = recordsOf(e.Records__c);
                Flag f = new Flag();
                for (Object item : items) rewriteRecord(item, f);
                if (f.changed) {
                    String text = JSON.serialize(items);
                    if (text.length() > RECORDS_LENGTH) throw new KvellDoor.RefusalException(TOO_MUCH);
                    if (out == null) out = new Kvell_Change__c(Id = e.Id);
                    out.Records__c = text;
                }
            }
            return out;
        }

        /**
         * A quick look at an entry's stored records, to skip reading it as values: only too widely (HIST-33). It holds the
         * person's id (their own record, or a record naming them), a piece of something looked for (mayHold, in the
         * stored text: escapes never touch a piece), an escape (\u) that might hide one, or the id of a record of theirs.
         */
        private Boolean mayChange(String raw) {
            if (raw.contains(p15) || raw.contains('\\u') || mayHold(raw, look)) return true;
            if (owned.isEmpty() || !(raw.contains('Kvell_Absence__c') || raw.contains('Kvell_Request__c') || raw.contains('Kvell_Message__c'))) return false;
            return namesOneOf(raw, owned);
        }

        /**
         * One record of an entry, changed in place (memoryDoor's erase): the person's own record's fields and their own
         * records' text by field name; then their name, address and mobile in the record's name and the listed fields of
         * its kind, before and after. Nothing else.
         */
        private void rewriteRecord(Object item, Flag f) {
            Map<String, Object> r = valuesOf(item);
            if (r == null) return;
            String o = r.get('o') instanceof String ? (String) r.get('o') : null;
            String rid = idText(r.get('id'));
            Boolean isSelf = 'Kvell_Teacher__c'.equals(o) && p18.equals(rid);
            List<String> wipe = isSelf ? PERSON_FIELDS : o != null && OWNED_TEXT.containsKey(o) && rid != null && owned.contains(rid) ? OWNED_TEXT.get(o) : NO_FIELDS;
            List<String> texts = o != null && NAMED_IN.containsKey(o) ? NAMED_IN.get(o) : NO_FIELDS;
            Object name = r.get('name');
            if (isSelf) {
                if (!FORMER.equals(name)) {
                    r.put('name', FORMER);
                    f.changed = true;
                }
            } else if (name instanceof String) {
                String now = taken((String) name, look);
                if (!now.equals(name)) {
                    r.put('name', now);
                    f.changed = true;
                }
            }
            rewriteValues(valuesOf(r.get('before')), wipe, texts, f);
            rewriteValues(valuesOf(r.get('after')), wipe, texts, f);
        }

        private void rewriteValues(Map<String, Object> values, List<String> wipe, List<String> texts, Flag f) {
            if (values == null) return;
            for (String k : wipe) {
                if (values.containsKey(k) && values.get(k) != null) {
                    values.put(k, null);
                    f.changed = true;
                }
            }
            for (String k : texts) {
                Object was = values.get(k);
                if (!(was instanceof String)) continue;
                String now = taken((String) was, look);
                if (!now.equals(was)) {
                    values.put(k, now);
                    f.changed = true;
                }
            }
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
