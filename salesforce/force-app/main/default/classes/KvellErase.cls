/**
 * Erasing a person's details (docs/protocol/history.md HIST-25 to HIST-34, access.md ACCESS-52 and ACCESS-53,
 * records.md DATA-67, file.md FILE-22; D282, D291), answering as the in-memory door (core/door/memoryDoor.js, its
 * erase, lookFor and takeOut) does, held to the same shared cases (KvellDoorCasesTest).
 *
 * KvellDoor.apply sends a change { erase, name, seen, location, jobs } here, after arriving at the location, inside its
 * savepoint: a refusal or any failure leaves everything as it was (HIST-31). `erase` checks who asks first
 * (ACCESS-52: an overseer; in a center moved over to People and access, a super admin who opens the location); the one
 * other way in, `keepErased` (a Kvell file's erased people, FILE-22), can only mark teachers the same
 * change has just made, and empty them. In a department a super admin doesn't open, KvellEraseElsewhere finds the person and
 * makes the checks, then has `carryOut` do the rest. Someone with several jobs is erased at every one, in one save (DATA-82): `carryOut`
 * finds the others and asks of them what is asked of the first. The person's row is locked (FOR UPDATE) before anything is checked, and what is
 * planned for them is checked again just before the first write; every change that adds or changes something for a
 * teacher locks that teacher's row first and reads whether they are erased after it (KvellDoor.forNobodyErased), so an
 * add racing an erasure either lands first and stops the erasure, or waits and is refused.
 *
 * What is taken out (as memoryDoor): the person's own record's fields and their own records' text by field name; their
 * names, addresses and mobiles from the listed text fields only (NAMED_IN, and the support log's place and detail),
 * matched by hand, code point by code point (Apex has no lookbehind): whole words, case folded simply, any spaces between
 * words, apostrophes alike, never NFC. A history entry's Records__c is parsed (JSON.deserializeUntyped), its values changed
 * in place by field name for that record's kind, and serialized again; a quick look on the stored text only decides
 * whether to parse, and can only ever look too widely (HIST-33): it needs every piece of one thing looked for (each run
 * of letters a to z and digits in it, so a piece of every word of a name), which no escape but a backslash-u one, no line break and no
 * case folding but the long s's and the Kelvin sign's can hide (any of those three makes it parse), never the matching
 * itself. What an erasure knowingly leaves is said in its answer (HIST-34, leftSaid).
 *
 * The writes are the only ones made past that person's own permissions, by one inner class (Eraser), to these fields
 * and no others (ACCESS-53): a teacher's Name, Email__c, Mobile__c, Employee_Number__c, Preferred_Channel__c, Active__c
 * and Erased__c; the text fields of OWNED_TEXT and NAMED_IN; a message's Status__c (Discarded, HIST-26); a history entry's
 * Label__c, Records__c and From_File__c (its date and maker never); a support line's Where__c and Detail__c. KvellPersonJobs takes out what
 * says that several jobs are theirs. The center's
 * last ID number is left alone (DATA-67). In a center moved over the names go from the access records and their entries too,
 * which KvellAccessStore alone writes, first of all, under the access lock the door takes before anything else.
 *
 * Sizes on Salesforce (HIST-31). Arithmetic from the governor limits, NOT measured in an org (KvellEraseTest's
 * aLargeHistoryIsReadInBatchesWithinTheLimits logs what one erasure of 153 entries took):
 * - Every limit here is for all the person's jobs together (DATA-82).
 * - History read in batches (keyset paging: by CreatedDate, past the entries of that second already read; no OFFSET),
 *   twice, oldest first (first for the teachers' earlier names, addresses and mobiles, the places' earlier names and
 *   whose removed records were the person's, then to rewrite). The first batch is FIRST_BATCH = 15 entries (15 of the
 *   largest, 131,072 characters, are 2 MB of text); each after it as many as fit in half the heap, what is held counted,
 *   at twice what an entry of the batch before took (at most MOST_BATCH = 1,000), each entry let go once read. The heap
 *   is checked after every entry. A batch is sized from the one before it, so a run of unusually large entries right
 *   after small ones could still overfill the heap as it loads: Salesforce then stops the transaction itself, nothing
 *   erased, in its own words.
 * - Queries (100): where the person is (1), the person locked (1), what is planned, twice (1 and 6 subqueries, which
 *   count too: 14), other teachers, rooms, programs and age groups (4), absences, requests and messages (3): 23; when
 *   anything is looked for in other text, message wording, notes, special days, meetings, daily counts, calendar
 *   events, the center and the support log as well (8): 31; plus the history's batches, P1 for the first read and P2
 *   for the second (each one batch for under 15 entries, so about 33 then, about 42 with the door's own, the two that
 *   ask whether the center is moved over among them). Moved over, seven more: the access lock (2), whether they have several
 *   jobs (1), the names taken out of access and of its copy (3) and those of people removed (1). For someone with several jobs, ten more,
 *   however many: their teachers (1), whether whoever asks opens every department (1), the others locked (1) and what is planned for all of
 *   them, first (7), the second time being in place of the one above. Every other read takes all their locations in one query, so three jobs
 *   take about 60 with short histories (KvellEraseElsewhereTest's threeJobsFitInOneErasure holds the count). The first
 *   read may spend half of what is left but QUERIES_KEPT = 27, the second what is left but QUERIES_AFTER = 3; over it
 *   the erasure is refused. At about 4 KB of heap an entry a batch holds about 375 entries and the first read about 24
 *   batches, so about 9,000 entries is what one erasure can read in practice, under the cap of MOST_ENTRIES = 20,000.
 * - Rows (50,000 a transaction): each read of the history costs its entries once, so at most 20,000 entries (40,000
 *   rows). 1,000 rows are kept spare for the door's own reads and its log; every other read (teachers, rooms, programs,
 *   age groups, the person's and others' records that may name them, the support log) gets what is left, its LIMIT set
 *   to that, and over it the erasure is refused.
 * - Heap (6 MB): besides a batch, what the first read learned (teachers' details, at most MOST_FOLLOWED = 5,000 followed
 *   records: every request in the history, and the person's absences and messages), the changed records outside the
 *   history (at most 2,000 of a kind) and rewritten entries before they are saved (200 or about a million characters).
 *   Past 70% of the heap the erasure stops in Kvell's words.
 * - CPU (10 s): the quick look is native string work (lower case, contains, and the digits of an entry that has every digit
 *   of a mobile, while none written another way has been found); only entries it can't rule out are parsed. A letter compared by
 *   hand is what costs: a name or address is tried only where Salesforce's own search finds a piece of it (placeAfter), never at
 *   every letter. KvellEraseElsewhereTest's threeJobsFitInOneErasure holds what three jobs take, and says it stage by stage.
 *   Past 70% of the CPU time it stops in Kvell's words.
 * - Writes: at most MOST_REWRITTEN = 2,000 entries rewritten, MOST_OTHERS = 2,000 records of any other kind changed,
 *   MOST_WRITTEN = 9,000 rows in all (Salesforce allows 10,000), in saves of 200 entries or a million characters,
 *   refused when fewer than SAVES_KEPT = 20 of Salesforce's 150 saves would be left.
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
    /** DATA-82: of someone with several jobs, at a location whoever asks opens, whatever keeps another job from it, a change of it too. */
    @TestVisible
    private static final String NOT_YET = 'This person\'s details can\'t be erased yet. ' + NOTHING;
    /** DATA-82: said when it is another of their jobs that changed, to someone who opens them all, or when their jobs aren't those whoever asks saw. */
    @TestVisible
    private static final String CHANGED = 'Something about this person changed since you opened it. ' + NOTHING;
    /** DATA-82: what was left at a location whoever erased may not open, whatever it is. */
    @TestVisible
    private static final String LEFT_ELSEWHERE = 'Their name or some of their details may still be in text you can\'t open. Someone who opens it can look.';
    public static final String TOO_MUCH = 'This person has too much history for Kvell to erase in one go. ' + NOTHING;
    /** HIST-32: what an address or a mobile taken out of text is written as. */
    @TestVisible
    private static final String REMOVED = '(removed)';
    /** As KvellRequestEmail's SUSPICIOUS_WHERE: the only support lines whose detail holds what came from outside, a sender's address (ACCESS-51). */
    private static final String SUSPICIOUS_WHERE = 'Suspicious mail';
    private static final Integer RECORDS_LENGTH = 131072; // a history entry's Records__c
    /** Said to a super admin once a person is erased, when someone removed from Kvell has that name: whether the two are one person, only people know. */
    @TestVisible
    private static final String SAME_NAME_REMOVED = 'Someone with this name was removed from Kvell. If it is the same person, take their name out there too.';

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
    /** Rewritten history entries saved together, at most; fewer when they hold more than PENDING_CHARS of text. */
    private static final Integer AT_ONCE = 200;
    private static final Integer PENDING_CHARS = 1000000;
    /** The history's first batch, read before anything tells how large its entries are: 15 of the largest (2 MB of text) fit. */
    private static final Integer FIRST_BATCH = 15;
    /** The history's batches, at most, however small its entries. */
    private static final Integer MOST_BATCH = 1000;
    /** Least heap reckoned for one history entry when sizing a batch. */
    private static final Integer LEAST_ROW = 2048;
    /** Tenths of the heap a batch of history may fill, what is already held counted. */
    private static final Integer BATCH_TENTHS = 5;
    /** Queries kept, while the history is first read, for everything after it (other reads, the second check, the second read's start, the door's log). */
    private static final Integer QUERIES_KEPT = 27;
    /** And, in a center moved over, for its access (outOfAccess), and in place of the one that asks whether there is a move (KvellMove.holdForErasing). */
    private static final Integer QUERIES_ACCESS = 5;
    /**
     * Queries kept, while the history is read the second time, for what follows it: at most two by the location's trigger, when
     * its contact named the person (KvellAccess.share), and one for the center's words in the answer.
     */
    @TestVisible
    private static final Integer QUERIES_AFTER = 3;
    /** Queries made when the second read ended, for a test. */
    @TestVisible
    private static Integer queriesRead = 0;
    /** Saves kept for the records outside the history, the person and the door's log, while rewritten entries are saved. */
    private static final Integer SAVES_KEPT = 20;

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
        'Kvell_Room__c' => new List<String>{ 'Name', 'Needs__c' },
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
    private static final Set<String> NO_KEYS = new Set<String>();
    /** The same, in small letters: a history entry's values are matched to them ignoring letter case. */
    private static final Set<String> PERSON_KEYS = loweredSet(PERSON_FIELDS);
    private static final Map<String, Set<String>> OWNED_KEYS = loweredAll(OWNED_TEXT);
    private static final Map<String, Set<String>> NAMED_KEYS = loweredAll(NAMED_IN);
    /** DATA-83: a room's need lines, held as one JSON text. */
    private static final String NEEDS = 'Needs__c';

    // ---------- what an erasure knowingly leaves (HIST-34, as memoryDoor's PLACES, KEPT, leftSaid) ----------

    /** The records whose name may hold a person's (rooms, programs, age groups), in the order the answer names them. */
    private static final List<String> PLACE_OBJECTS = new List<String>{ 'Kvell_Room__c', 'Kvell_Program__c', 'Kvell_Age_Group__c' };
    /** How many places the answer names before counting the rest. */
    private static final Integer NAMED_PLACES = 3;
    /** What is knowingly left, in this order (keptSaid gives the answer's words for each; one sentence says them). */
    private static final List<String> KEPT_ORDER = new List<String>{ 'earlierName', 'earlierPlace', 'shared', 'unknownSender', 'otherForm' };
    /** The two characters that fold to a letter a to z without being one: the long s (to s) and the Kelvin sign (to k). */
    private static final String LONG_S = '\u017F';
    private static final String KELVIN = '\u212A';

    // ---------- the characters (as wholeName.ts's SPACE, APOSTROPHES and wordy, and memoryDoor's addressy) ----------

    /** The spaces trimmed from either end and between a name's words, as wholeName.ts's SPACE (no U+FEFF). */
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
    /** The words of each name looked for in a title, as plainText has them. */
    private static Map<String, List<String>> plainWordsOf = new Map<String, List<String>>();
    private static Map<Integer, Boolean> wordyOf = new Map<Integer, Boolean>();
    private static Map<Integer, Boolean> digitOf = new Map<Integer, Boolean>();
    private static Map<Integer, Boolean> addressyOf = new Map<Integer, Boolean>();

    // ---------- the ways in ----------

    /**
     * HIST-25 to HIST-31: the person `change.erase` names, at `location` (where KvellDoor arrived), erased: all or
     * nothing, only by whoever may (KvellAccess.canErase) at a location they open,
     * only of someone already inactive with nothing planned from today on (on the
     * location's clock, `zone`), not changed since `seen`, and only with their name typed. Answers { entryId, ids, said }.
     */
    public static Map<String, Object> erase(Id location, Map<String, Object> change, Datetime seen, String zone) {
        mustBeAllowed();
        if (KvellLocations.isRefused(location)) {
            throw new KvellDoor.RefusalException('That ' + KvellAnswers.word('location', 'location') + ' isn\'t available. Please reload the page. ' + NOTHING);
        }
        Id personId = KvellLocations.idOf(change.get('erase'));
        if (personId == null || String.valueOf(personId.getSObjectType()) != 'Kvell_Teacher__c') {
            throw new KvellDoor.RefusalException('That person isn\'t here any more. ' + NOTHING);
        }
        Id at = KvellLocations.of(new Set<Id>{ personId }).get(personId); // null for one not there at all
        if (at != null && at != location) {
            throw new KvellDoor.RefusalException('That belongs to another ' + KvellAnswers.word('location', 'location') + '. ' + NOTHING);
        }
        // Locked first (no ORDER BY with FOR UPDATE): a change for them waits until this one is done, then sees them erased.
        // One still held once Salesforce stops waiting is said in Kvell's words (as KvellDoor.erasedLocked).
        List<Kvell_Teacher__c> found;
        try {
            found = [
                SELECT Id, Name, Center__c, Email__c, Mobile__c, Employee_Number__c, Active__c, Inactive_From__c, Erased__c,
                    LastModifiedDate, LastModifiedById, LastModifiedBy.FirstName, LastModifiedBy.Name
                FROM Kvell_Teacher__c WHERE Id = :personId WITH USER_MODE FOR UPDATE
            ];
        } catch (QueryException e) {
            if (!KvellDoor.isBusy(e)) throw e;
            throw new KvellDoor.RefusalException(KvellDoor.busyText(NOTHING));
        }
        if (found.isEmpty()) throw new KvellDoor.RefusalException('That person isn\'t here any more. ' + NOTHING);
        Kvell_Teacher__c t = found[0];
        if (t.Erased__c) throw new KvellDoor.RefusalException('This person\'s details were already erased. ' + NOTHING);
        if (seen != null && KvellDoor.savedSince(t, seen)) throw new KvellDoor.ChangedSinceException(KvellDoor.changedText(t, t.Name, NOTHING));
        Date today = todayIn(zone);
        if (isStillActive(t, today)) {
            throw new KvellDoor.RefusalException(t.Name + ' is still active. Make them inactive first. ' + NOTHING);
        }
        nothingPlanned(t, today);
        if (!(change.get('name') instanceof String) || !sameName((String) change.get('name'), t.Name)) {
            throw new KvellDoor.RefusalException('The name typed doesn\'t match. ' + NOTHING);
        }
        try {
            return carryOut(t, today, seen, false, change.get('jobs'));
        } catch (KvellDoor.RefusalException e) {
            // How much there is may be of a department whoever asks doesn't open (DATA-82).
            if (e.getMessage() != TOO_MUCH || KvellPersonJobs.isOpenEverywhere(personId)) throw e;
            throw new KvellDoor.RefusalException(KvellEraseElsewhere.NOT_IN_ONE_GO);
        }
    }

    /** Today where the clock is this zone's: each location by its own. */
    public static Date todayIn(String zone) {
        return Date.valueOf(KvellAccessNow.moment().format('yyyy-MM-dd', zone));
    }

    public static Boolean isStillActive(Kvell_Teacher__c t, Date today) {
        return t.Active__c && !(t.Inactive_From__c != null && t.Inactive_From__c <= today);
    }

    /** ACCESS-52: refused to anyone but whoever may erase. */
    public static void mustBeAllowed() {
        if (!KvellAccess.canErase()) throw new KvellDoor.RefusalException('Only a ' + (KvellAccessStore.movedOver() ? 'super admin' : 'Kvell overseer') + ' can erase a person\'s details. ' + NOTHING);
    }

    /**
     * The erasure itself, for `erase` and KvellEraseElsewhere alone, once each has made its checks of `t`, whose row it has
     * locked, on `today` at its location. `elsewhere`, whoever is signed in may not open that location: what they can't
     * read or write there is read and written by KvellEraseElsewhere, and the answer names no place. `jobsSeen` is what the change says of the
     * jobs whoever asks was shown, whatever that is: it is compared as text, and never used in a query.
     *
     * Someone with several jobs is erased at every one of them, or at none (DATA-82), this one first. What the others are asked, and what is
     * told of them, hangs on whether whoever is signed in opens the department of each (`isTold`): to anyone else nothing may say where or
     * what (docs/engineering/access-one-person.md, "Erasing them"). Who is joined is asked with the access lock held, which joining takes too.
     *
     * One taken apart since they were read leaves no other sign than `jobsSeen`. So another job named there refuses it as changed unless they are
     * exactly the person's now, and always to someone who doesn't open them all, who could else ask who is joined; and so does none named, last of
     * all, to someone who opens them all.
     */
    public static Map<String, Object> carryOut(Kvell_Teacher__c t, Date today, Datetime seen, Boolean elsewhere, Object jobsSeen) {
        mustBeAllowed();
        List<Kvell_Teacher__c> jobs = new List<Kvell_Teacher__c>{ t };
        Map<Id, Date> days = new Map<Id, Date>{ t.Id => today };
        Boolean isJoined = KvellPersonJobs.isJoined(t.Id);
        Boolean isOpen = isJoined && KvellPersonJobs.isEachOpen(t.Id);
        Boolean isTold = isOpen && !elsewhere;
        String since = elsewhere ? KvellEraseElsewhere.CHANGED : CHANGED;
        List<Object> saw = jobsSeen instanceof List<Object> ? (List<Object>) jobsSeen : new List<Object>();
        Boolean sawAnother = false;
        for (Object job : saw) if (job == null || !String.valueOf(t.Id).equals(job)) sawAnother = true;
        if (sawAnother && !(isOpen && KvellPersonJobs.areJobsOf(t.Id, saw))) throw new KvellDoor.ChangedSinceException(since);
        if (isJoined) {
            for (Kvell_Teacher__c other : othersOf(t, seen, elsewhere, isTold)) {
                jobs.add(other);
                days.put(other.Id, todayIn(KvellLocations.zoneOf(other.Center__r)));
            }
            mayGoToo(jobs, days, elsewhere, isTold);
            if (isOpen && !sawAnother) throw new KvellDoor.ChangedSinceException(since); // they open them all, and weren't shown them
        }
        ended('checks');
        // Everything outside the history is found and worked out first; nothing is written until all of it is.
        Eraser eraser = new Eraser(jobs, isJoined && !isTold);
        eraser.plan();
        // Checked again with the rows still locked, just before the first write (HIST-25).
        if (isJoined) mayGoToo(jobs, days, elsewhere, isTold);
        else if (elsewhere) KvellEraseElsewhere.nothingPlanned(t.Id, today);
        else nothingPlanned(t, today);
        // Written from here: access, or the draft of a move to it, the history as it is read the second time, then the records outside it and the person.
        List<String> names = new List<String>{ t.Name };
        if (isTold) for (Kvell_Teacher__c job : jobs) names.add(job.Name);
        Boolean isOffered = KvellAccessStore.movedOver() && isNameOfSomeoneRemoved(outOfAccess(eraser.namesLookedFor()), names);
        ended('access');
        KvellMove.takeNamesOut(eraser.namesLookedFor()); // the draft of a move not made yet; it holds one only when the center isn't moved over
        eraser.write();
        ended('records saved');
        if (isJoined) KvellPersonJobs.takeOut(KvellPersonJobs.withJob((String) t.Id)); // and with them when each takes them
        Id entryId;
        if (elsewhere) {
            entryId = KvellEraseElsewhere.log(jobs)[0];
        } else {
            entryId = KvellDoor.log(t.Center__c, LABEL, 'Teachers', 'Removed', GROUP_ID, lineOf(t.Id), null);
            jobs.remove(0);
            if (!jobs.isEmpty()) KvellEraseElsewhere.log(jobs);
        }
        List<String> said = saidOf(eraser.eachJob(), elsewhere, isTold);
        if (isOffered) said.add(SAME_NAME_REMOVED);
        return new Map<String, Object>{ 'entryId' => entryId, 'ids' => new Map<String, Object>(), 'said' => String.join(said, ' ') };
    }

    /** What the history's line holds of a job erased. */
    public static List<Map<String, Object>> lineOf(Id job) {
        return new List<Map<String, Object>>{
            new Map<String, Object>{ 'o' => 'Kvell_Teacher__c', 'id' => job, 'op' => 'erase', 'name' => FORMER, 'before' => null, 'after' => null }
        };
    }

    // ---------- a person's other jobs (DATA-82) ----------

    /**
     * The person's other jobs, in the order they were joined, locked. Refused when who is joined can't be read; and when any of their jobs, this
     * one too, was changed or joined since `seen`: said to someone who opens them all (`isTold`), and not which. To anyone else it is what one
     * still active is, or trying one `seen` after another would find when. Read past what whoever is signed in may open.
     */
    private static List<Kvell_Teacher__c> othersOf(Kvell_Teacher__c t, Datetime seen, Boolean elsewhere, Boolean isTold) {
        String notYet = elsewhere ? KvellEraseElsewhere.NOT_YET : NOT_YET;
        if (!KvellPersonJobs.areReadable()) throw new KvellDoor.RefusalException(notYet);
        List<Id> ids = KvellPersonJobs.sameAs(t.Id);
        ids.remove(ids.indexOf(t.Id));
        Map<Id, Kvell_Teacher__c> locked = KvellEraseElsewhere.held(new Set<Id>(ids));
        List<Kvell_Teacher__c> others = new List<Kvell_Teacher__c>();
        Boolean isChanged = seen == null || KvellPersonJobs.isJoinedSince(t.Id, seen);
        for (Id one : ids) {
            Kvell_Teacher__c other = locked.get(one);
            if (!isChanged && KvellDoor.savedSince(other, seen)) isChanged = true;
            others.add(other);
        }
        if (isChanged && isTold) throw new KvellDoor.ChangedSinceException(CHANGED);
        if (isChanged) throw new KvellDoor.RefusalException(notYet);
        return others;
    }

    /**
     * Refused when any of these jobs, the first being the one erased from, is still active or has something planned, each from its own
     * location's `days` on: asked of all of them at once, and said of the first that is so. Of another it is told only where every
     * one is open to whoever is signed in.
     */
    private static void mayGoToo(List<Kvell_Teacher__c> jobs, Map<Id, Date> days, Boolean elsewhere, Boolean isTold) {
        Map<Id, Kvell_Teacher__c> plans = KvellEraseElsewhere.plansOf(days);
        for (Integer i = 0; i < jobs.size(); i++) {
            Kvell_Teacher__c t = jobs[i];
            String ahead = aheadOf(plans.get(t.Id), days.get(t.Id));
            Boolean isActive = isStillActive(t, days.get(t.Id));
            if (!isActive && ahead == '') continue;
            if (elsewhere) throw new KvellDoor.RefusalException(KvellEraseElsewhere.NOT_YET);
            if (i > 0 && !isTold) throw new KvellDoor.RefusalException(NOT_YET);
            String at = i == 0 ? '' : ' at ' + t.Center__r.Name;
            throw new KvellDoor.RefusalException(
                isActive ? t.Name + ' is still active' + at + '. Make them inactive ' + (i == 0 ? '' : 'there ') + 'first. ' + NOTHING
                    : t.Name + ' still has ' + ahead + at + '. Take those off first. ' + NOTHING
            );
        }
    }

    // ---------- the access of a center moved over ----------

    /** The names an erasure looks for (HIST-30), and nothing else of the person's, taken out of a text of the access records. */
    private class NamesOut implements KvellAccessStore.TakesOut {
        private Look names = new Look();

        public NamesOut(Look look) {
            names.names = look.names;
            names.needles = look.needles;
            names.anywhere = look.anywhere;
        }

        public String takeOut(String text) {
            return taken(text, names);
        }
    }

    /** The access records once the names are out of them and of their entries; refused when they would no longer fit. */
    private static Map<String, Object> outOfAccess(NamesOut names) {
        try {
            return KvellAccessStore.takeNamesOut(names);
        } catch (KvellAccessStore.BusyException e) {
            throw new KvellDoor.RefusalException(KvellAccessStore.BUSY.replace('Nothing was saved.', NOTHING)); // the copy's record, held for longer than Salesforce waits
        } catch (KvellAccessStore.UnreadableException e) {
            throw new KvellDoor.RefusalException(TOO_MUCH);
        }
    }

    /** Whether someone removed from Kvell, whose own name isn't taken out yet, has exactly one of these names (memoryDoor's everyone()). */
    private static Boolean isNameOfSomeoneRemoved(Map<String, Object> center, List<String> names) {
        Map<String, Map<String, Object>> once = KvellMay.heldOnce(KvellMay.records(center.get('users')));
        Set<String> removed = new Set<String>();
        for (String id : once.keySet()) {
            Map<String, Object> user = once.get(id);
            if (id != null && KvellMay.idOf(user.get('Person')) != null && user.get('Removed') == true && user.get('Erased') != true) removed.add(id);
        }
        if (removed.isEmpty()) return false;
        for (User one : KvellAccessNow.named(KvellAccessNow.accounts(removed))) for (String name : names) if (sameName(one.Name, name)) return true;
        return false;
    }

    /** A room, program or age group here (HIST-34): its kind ('room', 'program', 'ageGroup') and its name now. */
    private class Place {
        public String kind;
        public String name;

        public Place(String kind, String name) {
            this.kind = kind;
            this.name = name;
        }
    }

    /** "a", "a and b", "a, b and c". */
    private static String listed(List<String> items) {
        if (items.size() < 2) return String.join(items, '');
        List<String> head = new List<String>();
        for (Integer i = 0; i < items.size() - 1; i++) head.add(items[i]);
        return String.join(head, ', ') + ' and ' + items[items.size() - 1];
    }

    /**
     * An erasure's answer, sentence by sentence (memoryDoor's saidOf): of the department erased from as of anyone; of another of theirs
     * (DATA-82) by its name to someone who opens them all, else that something may be left, as of what only another job told of the first
     * (`isMore`), said once however many there are. From `elsewhere`, of the first in the words for one that may not be open.
     */
    private static List<String> saidOf(List<Pile> jobs, Boolean elsewhere, Boolean isTold) {
        List<String> said = new List<String>{ LABEL + '.' };
        for (Integer i = 0; i < jobs.size(); i++) {
            Found one = jobs[i].told();
            String words = leftSaid(one.look.left, one.stillIn, one.kept, elsewhere);
            if (words == '') continue;
            if (i > 0) words = isTold ? jobs[i].person.Center__r.Name + ': ' + words : LEFT_ELSEWHERE;
            if (!said.contains(words)) said.add(words);
        }
        if (jobs[0].isMore() && !said.contains(LEFT_ELSEWHERE)) said.add(LEFT_ELSEWHERE);
        return said;
    }

    /**
     * The words for one of what is knowingly left, in the center's words (KIND-13). Asked only for what an answer says, so an
     * erasure that leaves nothing of a kind reads no words for it.
     */
    private static String keptSaid(String key) {
        if (key == 'earlierPlace') return 'their name in what ' + aPlaceSaid() + ' was called before';
        if (key == 'shared') return 'an email address or mobile another ' + KvellAnswers.word('teacher', 'teacher') + ' also has';
        if (key == 'earlierName') return 'a name they had before';
        if (key == 'unknownSender') return 'requests from senders Kvell can\'t link to them';
        return 'their mobile written another way';
    }

    /** "a room, program or age group", in the center's words. */
    private static String aPlaceSaid() {
        return KvellAnswers.aWord('room', 'room') + ', ' + KvellAnswers.word('program', 'program') + ' or ' + KvellAnswers.word('ageGroup', 'age group');
    }

    /** Why a name was left, in the answer's words, from leftBecause's code. */
    private static String reasonSaid(String left) {
        if (left == 'oneWord') return 'Kvell can\'t tell a name of one word from other people\'s';
        if (left == 'teacherNow') return 'another ' + KvellAnswers.word('teacher', 'teacher') + ' here has the same name';
        if (left == 'teacherBefore') return 'another ' + KvellAnswers.word('teacher', 'teacher') + ' here had the same name';
        if (left == 'placeNow') return aPlaceSaid() + ' here has the same name';
        return aPlaceSaid() + ' here had the same name';
    }

    /**
     * HIST-30, HIST-34: what an erasure's answer says after "Erased a person's details.", '' for nothing (memoryDoor's leftSaid): why their name was
     * left (`left`), the rooms, programs and age groups whose name still holds it (`stillIn`, three named in the center's
     * words, then "and N more") with the screen each is renamed in, and one sentence of what else was knowingly left
     * (`kept`, in KEPT_ORDER). `elsewhere`, in a department whoever erased may not open, nothing is said of who or what else
     * is there: no place is named, and all else left is one sentence, whatever it is.
     */
    private static String leftSaid(String left, List<Place> stillIn, Set<String> kept, Boolean elsewhere) {
        List<String> said = new List<String>();
        if (left != '' && !elsewhere) said.add('Their name was left in messages, notes and history lines: ' + reasonSaid(left) + '.');
        if (!stillIn.isEmpty() && elsewhere) {
            said.add('Their name is still in the name of a room, program or age group. Someone who opens that department can rename it.');
        } else if (!stillIn.isEmpty()) {
            Map<String, String> kindWord = new Map<String, String>{
                'room' => KvellAnswers.word('room', 'room'),
                'program' => KvellAnswers.word('program', 'special program'),
                'ageGroup' => KvellAnswers.word('ageGroup', 'age group')
            };
            List<String> named = new List<String>();
            Boolean inRooms = false;
            Boolean inCalendar = false;
            for (Integer i = 0; i < stillIn.size(); i++) {
                Place p = stillIn[i];
                if (p.kind == 'program') inCalendar = true;
                else inRooms = true;
                if (i < NAMED_PLACES) named.add('the ' + kindWord.get(p.kind) + ' ' + p.name);
            }
            if (stillIn.size() > NAMED_PLACES) named.add(String.valueOf(stillIn.size() - NAMED_PLACES) + ' more');
            String rooms = KvellAnswers.word('rooms', 'rooms');
            List<String> screens = new List<String>();
            if (inRooms) screens.add(KvellAnswers.capital(rooms));
            if (inCalendar) screens.add('Calendar');
            said.add('Their name is still in ' + listed(named) + '. Rename ' + (stillIn.size() == 1 ? 'it' : 'them') + ' in ' + listed(screens) + '. '
                + (stillIn.size() == 1 ? 'Messages and history that mention it keep the old name.' : 'Messages and history that mention them keep the old names.'));
        }
        List<String> phrases = new List<String>();
        // From elsewhere they are counted, never said, and no words are read for them.
        for (String key : KEPT_ORDER) if (kept.contains(key)) phrases.add(elsewhere ? key : keptSaid(key));
        if (elsewhere) {
            if (left != '' || !phrases.isEmpty()) said.add('Their name or some of their details may still be in other text there. Someone who opens that department can look.');
        } else if (!phrases.isEmpty()) said.add('Some of their details may still be in other text: ' + listed(phrases) + '.');
        return String.join(said, ' ');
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
                (SELECT Date__c FROM Covers__r WHERE Date__c >= :today),
                (SELECT Date__c FROM Stand_Ins__r WHERE Date__c >= :today),
                (SELECT Effective_Until__c FROM Usual_Blocks__r WHERE Effective_Until__c = null OR Effective_Until__c >= :today),
                (SELECT Id FROM Requests__r WHERE Status__c = 'New'),
                (SELECT Effective_Until__c FROM Meetings__r WHERE Effective_Until__c = null OR Effective_Until__c >= :today),
                (SELECT Date__c FROM Day_Changes__r WHERE Date__c >= :today)
            FROM Kvell_Teacher__c WHERE Id = :personId WITH USER_MODE
        ];
        return aheadOf(p, today);
    }

    /** What these records of a teacher's plans, read from `today` or from an earlier day on, say is planned from `today` on, in the same words. */
    public static String aheadOf(Kvell_Teacher__c p, Date today) {
        // Counted in for loops, which read past the first 200 of a kind.
        Integer covers = 0;
        for (Kvell_Cover__c c : p.Covers__r) if (c.Date__c >= today) covers++;
        for (Kvell_Cover__c c : p.Stand_Ins__r) if (c.Date__c >= today) covers++;
        Integer blocks = 0;
        for (Kvell_Usual_Block__c b : p.Usual_Blocks__r) if (b.Effective_Until__c == null || b.Effective_Until__c >= today) blocks++;
        Integer requests = 0;
        for (Kvell_Request__c r : p.Requests__r) requests++;
        Integer meetings = 0;
        for (Kvell_Meeting__c m : p.Meetings__r) if (m.Effective_Until__c == null || m.Effective_Until__c >= today) meetings++;
        Integer dayChanges = 0;
        for (Kvell_Day_Change__c d : p.Day_Changes__r) if (d.Date__c >= today) dayChanges++;
        List<String> found = new List<String>();
        counted(found, covers, 'a cover from today on', 'covers from today on');
        // The words are read only when there is a block to say.
        if (blocks > 0) counted(found, blocks, KvellAnswers.aWord('usualSchedule', 'usual schedule') + ' block', KvellAnswers.word('usualSchedule', 'usual schedule') + ' blocks');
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
    public static Boolean sameName(String a, String b) {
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

    /** The code point at `i`, or -1 past either end (wholeName.ts's pointAt). */
    private static Integer pointAt(String text, Integer i) {
        return i >= 0 && i < text.length() ? text.codePointAt(i) : -1;
    }

    /** The code point ending just before `i`, or -1 at the start (wholeName.ts's pointBefore). */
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

    /** HIST-30: a letter, a digit or a mark (wholeName.ts's wordy); -1 (no character) is none. */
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

    /** HIST-30: the words of a name, split at any spaces (SPACES), each as its code points (wholeName.ts's nameWords). */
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

    /**
     * What a piece (Piece) is searched for in: `text` in small letters, the long s as the s it folds to. Null when a letter takes more or less
     * room so (the capital I with a dot), since a place in it would then be another in `text`: that text is looked through letter by letter.
     */
    private static String searchable(String text) {
        String plain = lower(text).replace(LONG_S, 's');
        return plain.length() == text.length() ? plain : null;
    }

    /** The longest run of a name's first word, or of an address, that every match holds as it is in `searchable`; '' when there is none. */
    private class Piece {
        public String text = '';
        /** How far into the match it stands. */
        public Integer at = 0;

        public Piece(List<Integer> points) {
            List<String> run = new List<String>();
            Integer place = 0;
            Integer runAt = 0;
            Integer longest = 0;
            for (Integer c : points) {
                if (isSearchable(c)) {
                    if (run.isEmpty()) runAt = place;
                    run.add(folded(c));
                    if (run.size() > longest) {
                        longest = run.size();
                        text = String.join(run, '');
                        at = runAt;
                    }
                } else {
                    run = new List<String>();
                }
                place += widthOf(c);
            }
        }
    }

    /** Whether whatever matches this letter is the same letter once in small letters: no apostrophe, and none of those FOLD_TO is about (but s, as `searchable` has it). */
    private static Boolean isSearchable(Integer c) {
        if (c < 128) return c != 39;
        return !APOSTROPHES.contains(c) && c != DOTTED_I && !FOLD_TO.containsKey(c) && !FOLD_TO.values().contains(folded(c).codePointAt(0));
    }

    /** The next place from `start` on where what `piece` is of may begin in `text`, whose `searchable` is `plain`; -1 when there is none. */
    private static Integer placeAfter(String text, String plain, Piece piece, Integer start) {
        if (plain == null || piece.text == '') return start < text.length() ? start : -1;
        Integer found = plain.indexOf(piece.text, start + piece.at);
        return found < 0 ? -1 : found - piece.at;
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
     * HIST-30: whether a name found at text[start, finish) stands whole (wholeName.ts's standsWhole): no letter, digit or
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

    /** HIST-30: where the name of `words` stands whole in `text`, as start and end pairs, first to last (wholeName.ts's wholeNameAt). */
    private static List<Integer> wholeNameAt(String text, List<List<Integer>> words) {
        return text == null ? new List<Integer>() : wholeNameAt(text, searchable(text), words);
    }

    /** The same of a text whose `searchable` is `plain`, for one looked through for several names. */
    private static List<Integer> wholeNameAt(String text, String plain, List<List<Integer>> words) {
        List<Integer> found = new List<Integer>();
        if (words.isEmpty()) return found;
        Piece piece = new Piece(words[0]);
        Integer i = placeAfter(text, plain, piece, 0);
        while (i >= 0) {
            Integer finish = nameEndAt(text, i, words);
            Boolean isWhole = finish >= 0 && standsWhole(text, i, finish);
            if (isWhole) {
                found.add(i);
                found.add(finish);
            }
            i = placeAfter(text, plain, piece, isWhole ? finish : i + 1); // a whole one may start inside one that wasn't
        }
        return found;
    }

    /**
     * Whether a position's title holds any of these names whole, of those with two words or more (wholeName.ts's namesSomeone): when one is
     * added, and for each title typed when a center is moved over (KvellMayMove). One over 80 characters is refused before this is asked of
     * it, so it isn't looked through. A title without every word of a name is passed quickly: looking a character at a time is too slow for
     * every title and every name. Letters are folded there as sameLetter folds them, so it only ever looks too widely (HIST-33).
     */
    public static Boolean namesSomeone(String title, Set<String> names) {
        if (title == null || title.length() > 80) return false;
        String plainTitle = plainText(pointsOf(title));
        for (String name : names) {
            if (name == null) continue;
            List<String> plainWords = plainWordsOf.get(name);
            if (plainWords == null) {
                plainWords = new List<String>();
                for (List<Integer> word : wordsOf(name)) plainWords.add(plainText(word));
                plainWordsOf.put(name, plainWords);
            }
            if (plainWords.size() < 2) continue;
            Boolean mayHold = true;
            for (String word : plainWords) mayHold = mayHold && plainTitle.contains(word);
            if (mayHold && !wholeNameAt(title, wordsOf(name)).isEmpty()) return true;
        }
        return false;
    }

    /** Text with each letter folded and every apostrophe the straight one, so what matches ignoring them is the same text. */
    private static String plainText(List<Integer> points) {
        List<String> plain = new List<String>();
        for (Integer c : points) plain.add(APOSTROPHES.contains(c) ? '\'' : folded(c));
        return String.join(plain, '');
    }

    /** HIST-30: two names are the same name: the one is the other whole, by the same matching (memoryDoor's namesEqual). */
    private static Boolean namesEqual(List<List<Integer>> a, String b) {
        String whole = numberText(b);
        return !a.isEmpty() && nameEndAt(whole, 0, a) == whole.length();
    }

    /** HIST-32: where `address` (its code points, trimmed) is written whole in `text`, whose `searchable` is `plain`, letter case ignored (memoryDoor's addressAt). */
    private static List<Integer> addressAt(String text, String plain, List<Integer> address) {
        List<Integer> found = new List<Integer>();
        if (address.isEmpty()) return found;
        Integer n = text.length();
        Piece piece = new Piece(address);
        Integer i = placeAfter(text, plain, piece, 0);
        while (i >= 0) {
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
                    i = placeAfter(text, plain, piece, at);
                    continue;
                }
            }
            i = placeAfter(text, plain, piece, i + 1);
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
     * A piece of what is looked for that a SOQL LIKE can test (HIST-33): its longest run of digits and of letters a to z
     * but k and s (Salesforce's own letter-case rules may fold another character to those two), ignoring case; null when
     * there is none.
     */
    public static String likePieceOf(String needle) {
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

    /**
     * HIST-33: the pieces every match of `needle` holds, whatever the letter case, the spaces or apostrophes between its
     * words, or how stored JSON escapes it (no escape but a backslash-u one touches a letter or digit): each run of letters a to z
     * and digits 0 to 9, in small letters, so every word of a name gives its own (the whole word when it is no more than
     * those). A character of text that matches one of those letters without being it is the long s or the Kelvin sign,
     * which mayHold takes as a match anywhere.
     */
    @TestVisible
    private static List<String> piecesOf(String needle) {
        List<String> pieces = new List<String>();
        List<Integer> run = new List<Integer>();
        for (Integer i = 0; i <= needle.length(); i++) {
            Integer c = i < needle.length() ? asciiLower(needle.charAt(i)) : -1;
            if ((c >= 48 && c <= 57) || (c >= 97 && c <= 122)) {
                run.add(c);
                continue;
            }
            if (!run.isEmpty()) {
                String piece = String.fromCharArray(run);
                if (!pieces.contains(piece)) pieces.add(piece);
            }
            run = new List<Integer>();
        }
        return pieces;
    }

    /** HIST-34: the digits 0 to 9 of `text`, all else left out (memoryDoor's digitsOf). */
    private static String digitsOf(String text) {
        return text == null ? '' : text.replaceAll('[^0-9]+', '');
    }

    /**
     * HIST-34: whether `text` still holds one of the mobiles looked for written another way: its digits 0 to 9 hold the
     * mobile's (`mobileDigits`, those of 7 or more; memoryDoor's writtenAnotherWay).
     */
    @TestVisible
    private static Boolean writtenAnotherWay(String text, List<String> mobileDigits) {
        return mayHaveDigits(text, mobileDigits) && holdsOneOf(digitsOf(text), mobileDigits);
    }

    /** Whether `text` has every digit of one of these mobiles, in any order: a quick look only, before its own digits are taken out of it. */
    private static Boolean mayHaveDigits(String text, List<String> mobileDigits) {
        if (String.isEmpty(text)) return false;
        for (String d : mobileDigits) {
            Boolean all = true;
            for (Integer i = 0; all && i < d.length(); i++) all = text.contains(d.substring(i, i + 1));
            if (all) return true;
        }
        return false;
    }

    private static Boolean holdsOneOf(String digits, List<String> mobileDigits) {
        for (String d : mobileDigits) if (digits.contains(d)) return true;
        return false;
    }

    /** One of the person's names looked for, with the longer names that hold it (its shields). */
    private class NameLook {
        /** As it was held, but one space between its words. */
        public String name;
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
        /** The quick look (piecesOf): for each thing looked for, the pieces all of which a match holds; `anywhere` when one has none. */
        public List<List<String>> needles = new List<List<String>>();
        public Boolean anywhere = false;
        /** A SOQL LIKE pattern for each thing looked for ('%' when one has no piece). */
        public List<String> likes = new List<String>();
        /** HIST-34: the digits of each mobile looked for that has 7 or more of 0 to 9. */
        public List<String> mobileDigits = new List<String>();

        public Boolean searching() {
            return !names.isEmpty() || !addresses.isEmpty() || !mobiles.isEmpty();
        }

        public void piece(String needle) {
            List<String> pieces = piecesOf(needle);
            if (pieces.isEmpty()) anywhere = true;
            else needles.add(pieces);
            String p = likePieceOf(needle);
            likes.add(p == null ? '%' : '%' + p + '%');
        }

        /** A mobile's pieces; its LIKE pattern, when it has 7 digits or more, is those digits in order with anything between, so it finds it written another way too. */
        public void mobile(String m) {
            List<String> pieces = piecesOf(m);
            if (pieces.isEmpty()) anywhere = true;
            else needles.add(pieces);
            String d = digitsOf(m);
            if (d.length() >= 7) {
                mobileDigits.add(d);
                String pattern = '%';
                for (Integer i = 0; i < d.length(); i++) pattern += d.substring(i, i + 1) + '%';
                likes.add(pattern);
            } else {
                String p = likePieceOf(m);
                likes.add(p == null ? '%' : '%' + p + '%');
            }
        }
    }

    /** HIST-30: a name is looked for only with two words or more and when it is no other's (memoryDoor's nameUsable). */
    private static Boolean usable(List<List<Integer>> words, List<String> theirs) {
        if (words.size() < 2) return false;
        for (String o : theirs) if (namesEqual(words, o)) return false;
        return true;
    }

    /** HIST-30: a longer name that holds `words` whole (memoryDoor's holds). */
    private static Boolean holds(String longer, List<List<Integer>> words) {
        return !namesEqual(words, longer) && !wholeNameAt(numberText(longer), words).isEmpty();
    }

    /**
     * HIST-30, HIST-32: the look for a person's names (now first, then earlier, as held), against `theirs` (other teachers'
     * names now and before, and the location's rooms, programs and age groups now and before), their addresses and
     * mobiles, already left without those another teacher has or had. A name is used only with two words or more and no
     * other's; its shields are the longer names of `theirs` that hold it (memoryDoor's lookFor, nameUsable and holds).
     */
    private static Look lookFor(List<String> names, List<String> theirs, List<String> addresses, List<String> mobiles) {
        Look look = new Look();
        for (String name : names) {
            List<List<Integer>> words = wordsOf(name);
            if (!usable(words, theirs)) continue;
            NameLook n = new NameLook();
            n.name = squeezed(name, SPACES);
            n.words = words;
            for (String s : theirs) if (holds(s, words)) n.shields.add(wordsOf(s));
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
            look.mobile(m);
        }
        return look;
    }

    /**
     * Whether a quick look can't rule out that `text` holds something `look` looks for (HIST-33: too widely, never too
     * narrowly): every piece of one thing looked for is in it, letter case ignored, or it holds a long s or a Kelvin sign.
     */
    private static Boolean mayHold(String text, Look look) {
        if (text == null || !look.searching()) return false;
        if (look.anywhere) return true;
        if (text.contains(LONG_S) || text.contains(KELVIN)) return true;
        String lowered = lower(text);
        for (List<String> pieces : look.needles) {
            Boolean all = true;
            for (String p : pieces) {
                if (!lowered.contains(p)) {
                    all = false;
                    break;
                }
            }
            if (all) return true;
        }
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
        String plain = searchable(text); // once, for everything looked for
        for (NameLook n : look.names) {
            List<Integer> spans = wholeNameAt(text, plain, n.words);
            if (spans.isEmpty()) continue;
            List<Integer> guarded = new List<Integer>();
            for (List<List<Integer>> s : n.shields) guarded.addAll(wholeNameAt(text, plain, s));
            for (Integer i = 0; i < spans.size(); i += 2) {
                Boolean shielded = false;
                for (Integer j = 0; j < guarded.size(); j += 2) {
                    if (spans[i] < guarded[j + 1] && spans[i + 1] > guarded[j]) shielded = true;
                }
                if (!shielded) found.add(new Hit(spans[i], spans[i + 1], FORMER, found.size()));
            }
        }
        for (List<Integer> a : look.addresses) addHits(found, addressAt(text, plain, a), REMOVED);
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
        List<String> looked = new List<String>();
        for (String m : mobiles) if (mobileUsable(m)) looked.add(numberText(m));
        List<String> trimmedAddresses = new List<String>();
        for (String a : addresses) if (numberText(a).length() > 0) trimmedAddresses.add(numberText(a));
        return taken(text, lookFor(names, theirs, trimmedAddresses, looked));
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

    /**
     * HIST-26, HIST-27: what the history last gave a record of the person's kinds (memoryDoor's lastHeld): the last
     * Teacher__c any of its values gave it, before then after, entry by entry (null when none ever named one: linked to
     * nobody), and a request's last sender's whole address (From__c, found the same way).
     */
    private class Followed {
        public String o;
        public String teacher;
        public String sender = '';
    }

    /** The key `values` holds `field` under, letter case ignored (a field once sent as reason__c), or null when none. */
    private static String keyOf(Map<String, Object> values, String field) {
        if (values == null) return null;
        if (values.containsKey(field)) return field;
        for (String k : values.keySet()) if (k != null && k.equalsIgnoreCase(field)) return k;
        return null;
    }

    /** The value `values` holds of `field`, letter case ignored; null when none. */
    private static Object fieldOf(Map<String, Object> values, String field) {
        String k = keyOf(values, field);
        return k == null ? null : values.get(k);
    }

    /** Field names in small letters, to be matched ignoring letter case. */
    private static Set<String> loweredSet(List<String> fields) {
        Set<String> out = new Set<String>();
        for (String f : fields) out.add(lower(f));
        return out;
    }

    private static Map<String, Set<String>> loweredAll(Map<String, List<String>> fields) {
        Map<String, Set<String>> out = new Map<String, Set<String>>();
        for (String o : fields.keySet()) out.put(o, loweredSet(fields.get(o)));
        return out;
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

    /** The most heap an erasure was seen to hold (tests log it). */
    @TestVisible
    private static Integer mostHeap = 0;

    /** The processor time used by the end of each stage of an erasure, in milliseconds (a test says it). */
    @TestVisible
    private static List<String> stages = new List<String>();

    private static void ended(String stage) {
        stages.add(stage + ' ' + Limits.getCpuTime());
    }

    /** Stops in Kvell's own words well before Salesforce would stop the save (HIST-31). */
    private static void guard() {
        mostHeap = Math.max(mostHeap, Limits.getHeapSize());
        if (Limits.getHeapSize() * 10 > Limits.getLimitHeapSize() * SHARE_TENTHS || Limits.getCpuTime() * 10 > Limits.getLimitCpuTime() * SHARE_TENTHS) {
            throw new KvellDoor.RefusalException(TOO_MUCH);
        }
    }

    private static Boolean same(String a, String b) {
        return a == null ? b == null : a.equals(b);
    }

    /** The names, addresses and mobiles at one department that aren't the person's, now and before (Pile.othersHere). */
    private class Others {
        public List<String> now = new List<String>();
        public List<String> before = new List<String>();
        public Set<String> addresses = new Set<String>(); // in small letters
        public Set<String> mobiles = new Set<String>();
        public List<Place> places = new List<Place>();
        public List<String> placeNames = new List<String>();
        /** Teachers' names now, then before, then the places' now and before. */
        public List<String> names = new List<String>();
    }

    /** What a look finds at one department: what is looked for there, and what is knowingly left (HIST-34). */
    private class Found {
        public Look look;
        /** The rooms, programs and age groups whose name now holds a name looked for, in the answer's order. */
        public List<Place> stillIn = new List<Place>();
        /** What else (KEPT_ORDER's keys). */
        public Set<String> kept = new Set<String>();
    }

    /**
     * One job of the person erased, and its department: what was read there, what is looked for there, and what of it changes. It reads and
     * saves nothing itself; the Eraser gives it each record and each line of its own department's history, twice, and saves what it answers.
     */
    private class Pile {
        public Kvell_Teacher__c person;
        public Id place;
        private String p18;
        private String p15;
        /** Of all the person has or had, at any of their jobs. */
        public Found full;
        /** DATA-82: of what this job alone held of them, when only that may be told; else null. */
        public Found own;
        private List<Found> looks;
        /** Teacher id -> what their record held in the history. */
        private Map<String, Held> held = new Map<String, Held>();
        /** Record id -> what the history last gave it: every request, and absences and messages from when they were the person's. */
        public Map<String, Followed> followed = new Map<String, Followed>();
        /** HIST-30: every name a room, program or age group had in the history (any Name before or after), trimmed, none blank, each once. */
        private List<String> placesBefore = new List<String>();
        /** Records of the person's kinds that still exist, among those read. */
        private Set<String> live = new Set<String>();
        /** HIST-34: requests that still exist and name no teacher (linked to nobody). */
        private Set<String> liveNobody = new Set<String>();
        /** The person's own records (HIST-26), live or removed, by id (18 and 15 characters). */
        private Set<String> owned = new Set<String>();
        public List<Kvell_Teacher__c> others = new List<Kvell_Teacher__c>();
        public List<Kvell_Room__c> rooms = new List<Kvell_Room__c>();
        public List<Kvell_Program__c> programs = new List<Kvell_Program__c>();
        public List<Kvell_Age_Group__c> ageGroups = new List<Kvell_Age_Group__c>();

        public Pile(Kvell_Teacher__c t) {
            person = t;
            place = t.Center__c;
            p18 = String.valueOf(t.Id);
            p15 = p18.left(15);
        }

        /** What is told of it: all of it, or only what its own job tells. */
        public Found told() {
            return own == null ? full : own;
        }

        /** DATA-82: something is left here that only another job of theirs tells. */
        public Boolean isMore() {
            return told().stillIn.size() < full.stillIn.size() || !told().kept.containsAll(full.kept);
        }

        // ---------- the first read of its history ----------

        public void learnFrom(String raw) {
            if (String.isBlank(raw)) return;
            Boolean teachers = raw.contains('Kvell_Teacher__c');
            Boolean requests = raw.contains('Kvell_Request__c');
            Boolean places = raw.contains('Kvell_Room__c') || raw.contains('Kvell_Program__c') || raw.contains('Kvell_Age_Group__c');
            Boolean doubt = raw.contains('\\u');
            if (!teachers && !requests && !places && !doubt) {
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
                } else if (PLACE_OBJECTS.contains(o)) {
                    placeName(fieldOf(before, 'Name'));
                    placeName(fieldOf(after, 'Name'));
                } else if (OWNED_TEXT.containsKey(o)) {
                    followFrom(o, rid, before, after);
                }
            }
        }

        /** HIST-30: a name a room, program or age group had (memoryDoor's placeNamesBefore). */
        private void placeName(Object value) {
            String name = heldText(value);
            if (name != null && !placesBefore.contains(name)) placesBefore.add(name);
        }

        /**
         * HIST-26, HIST-27 (memoryDoor's lastHeld): the last Teacher__c any of a record's values gives it, before then after,
         * and a request's last sender. A request is followed whatever it names, since whether it ends linked to nobody is
         * known only at the end; an absence or a message from when it was the person's.
         */
        private void followFrom(String o, String rid, Map<String, Object> before, Map<String, Object> after) {
            Boolean request = 'Kvell_Request__c'.equals(o);
            Followed f = followed.get(rid);
            String teacher = f == null ? null : f.teacher;
            String sender = f == null ? '' : f.sender;
            for (Map<String, Object> values : new List<Map<String, Object>>{ before, after }) {
                if (values == null) continue;
                String teacherKey = keyOf(values, 'Teacher__c');
                if (teacherKey != null) teacher = idText(values.get(teacherKey));
                String fromKey = request ? keyOf(values, 'From__c') : null;
                if (fromKey != null) sender = senderAddress(values.get(fromKey));
            }
            if (f == null) {
                if (!request && !p18.equals(teacher)) return;
                f = new Followed();
                f.o = o;
                followed.put(rid, f);
            }
            f.teacher = teacher;
            f.sender = sender;
        }

        /** heldBy: a teacher record's Name, Email__c and Mobile__c before and after, in the history's order. */
        private void heldFrom(String teacherId, Map<String, Object> before, Map<String, Object> after) {
            if (!held.containsKey(teacherId)) held.put(teacherId, new Held());
            Held h = held.get(teacherId);
            addHeld(h.names, fieldOf(before, 'Name'), fieldOf(after, 'Name'));
            addHeld(h.emails, fieldOf(before, 'Email__c'), fieldOf(after, 'Email__c'));
            addHeld(h.mobiles, fieldOf(before, 'Mobile__c'), fieldOf(after, 'Mobile__c'));
        }

        private void addHeld(List<String> values, Object before, Object after) {
            String b = heldText(before);
            String a = heldText(after);
            if (b != null && !values.contains(b)) values.add(b);
            if (a != null && !values.contains(a)) values.add(a);
        }

        /** heldBy: every value a teacher's record held of `field`: `now` first, then the history's, trimmed, none blank, each once. */
        public List<String> heldBy(Id teacherId, String field, String now) {
            List<String> values = new List<String>();
            String first = heldText(now);
            if (first != null) values.add(first);
            Held h = held.get(String.valueOf(teacherId));
            if (h == null) return values;
            List<String> history = field == 'Name' ? h.names : field == 'Email__c' ? h.emails : h.mobiles;
            for (String v : history) if (!values.contains(v)) values.add(v);
            return values;
        }

        /** Adds what this job has and had of the person to what is known of them. */
        public void tell(Held known) {
            addNew(known.names, heldBy(person.Id, 'Name', person.Name));
            addNew(known.emails, heldBy(person.Id, 'Email__c', person.Email__c));
            addNew(known.mobiles, heldBy(person.Id, 'Mobile__c', person.Mobile__c));
        }

        private void addNew(List<String> known, List<String> values) {
            for (String v : values) if (!known.contains(v)) known.add(v);
        }

        // ---------- what is looked for ----------

        /** Works out what is looked for here, of all that is `known` of the person; `ownToo`, apart from it, of what this job alone held. */
        public void lookAt(Held known, Boolean ownToo) {
            Others here = othersHere();
            full = lookFrom(known, here);
            if (ownToo) {
                Held alone = new Held();
                tell(alone);
                own = lookFrom(alone, here);
            }
            looks = own == null ? new List<Found>{ full } : new List<Found>{ full, own };
        }

        /** What the other teachers here have and had, and the places here, gathered once for both looks. */
        private Others othersHere() {
            Others here = new Others();
            for (Kvell_Teacher__c o : others) {
                String name = numberText(o.Name);
                if (name.length() > 0) here.now.add(name);
                here.before.addAll(heldBy(o.Id, 'Name', null));
                for (String a : heldBy(o.Id, 'Email__c', o.Email__c)) here.addresses.add(lower(a));
                here.mobiles.addAll(heldBy(o.Id, 'Mobile__c', o.Mobile__c));
            }
            for (Kvell_Room__c r : rooms) addPlace(here.places, 'room', r.Name);
            for (Kvell_Program__c p : programs) addPlace(here.places, 'program', p.Name);
            for (Kvell_Age_Group__c g : ageGroups) addPlace(here.places, 'ageGroup', g.Name);
            for (Place p : here.places) here.placeNames.add(p.name);
            here.names.addAll(here.now);
            here.names.addAll(here.before);
            here.names.addAll(here.placeNames);
            here.names.addAll(placesBefore);
            return here;
        }

        private void addPlace(List<Place> places, String kind, String name) {
            String trimmedName = numberText(name);
            if (trimmedName.length() > 0) places.add(new Place(kind, trimmedName));
        }

        /**
         * lookFor: of what a person has or had (`known`), the names, addresses and mobiles to look for here, why their name now isn't (`left`),
         * the places whose name now holds a name looked for (`stillIn`) and what is knowingly left that the look alone tells (`kept`).
         */
        private Found lookFrom(Held known, Others here) {
            Found found = new Found();
            List<String> otherNow = here.now;
            List<String> otherBefore = here.before;
            List<Place> placesNow = here.places;
            List<String> placeNames = here.placeNames;
            List<String> theirs = here.names;
            List<String> ownNames = known.names;
            List<String> allAddresses = known.emails;
            List<String> addresses = new List<String>();
            for (String a : allAddresses) if (!here.addresses.contains(lower(a))) addresses.add(a);
            List<String> allMobiles = new List<String>();
            for (String m : known.mobiles) if (mobileUsable(m)) allMobiles.add(m);
            List<String> mobiles = new List<String>();
            for (String m : allMobiles) if (!here.mobiles.contains(m)) mobiles.add(m);
            Look look = lookFor(ownNames, theirs, addresses, mobiles);
            String current = numberText(person.Name);
            found.look = look;
            look.left = leftBecause(current, otherNow, otherBefore, placeNames, placesBefore);
            // HIST-34: an earlier name of theirs not looked for; an earlier place name, no place's now, holding a name looked
            // for; an address or mobile left because another teacher here has or had it.
            for (String n : ownNames) {
                List<List<Integer>> words = wordsOf(n);
                if (!namesEqual(words, current) && !usable(words, theirs)) {
                    found.kept.add('earlierName');
                    break;
                }
            }
            for (String p : placesBefore) {
                if (!holdsOne(look, p)) continue;
                List<List<Integer>> words = wordsOf(p);
                Boolean stillOne = false;
                for (String x : placeNames) {
                    if (namesEqual(words, x)) {
                        stillOne = true;
                        break;
                    }
                }
                if (!stillOne) {
                    found.kept.add('earlierPlace');
                    break;
                }
            }
            if (addresses.size() < allAddresses.size() || mobiles.size() < allMobiles.size()) found.kept.add('shared');
            for (Place p : placesNow) if (holdsOne(look, p.name)) found.stillIn.add(p);
            return found;
        }

        /** HIST-30: whether a place's name holds a name looked for (memoryDoor's holdsOne). */
        private Boolean holdsOne(Look look, String placeName) {
            for (NameLook n : look.names) if (holds(placeName, n.words)) return true;
            return false;
        }

        /** HIST-30: a code for why a person's name isn't looked for, which reasonSaid puts in words, or '' when it is (memoryDoor's nameLeftBecause). */
        private String leftBecause(String name, List<String> otherNow, List<String> otherBefore, List<String> placesNow, List<String> placesHad) {
            List<List<Integer>> words = wordsOf(name);
            if (words.size() < 2) return 'oneWord';
            for (String o : otherNow) if (namesEqual(words, o)) return 'teacherNow';
            for (String o : otherBefore) if (namesEqual(words, o)) return 'teacherBefore';
            for (String p : placesNow) if (namesEqual(words, p)) return 'placeNow';
            for (String p : placesHad) if (namesEqual(words, p)) return 'placeBefore';
            return '';
        }

        // ---------- what changes ----------

        public Set<Id> followedOf(String o) {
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

        /** A record here gone through: what was the person's is taken out whole, their name, address and mobile from the rest. Answers it as it is to be saved, or null. */
        public SObject through(String o, SObject r) {
            Boolean mine = theirsNow(o, r);
            if (OWNED_TEXT.containsKey(o)) live.add(String.valueOf(r.Id));
            if (o == 'Kvell_Request__c' && r.get('Teacher__c') == null) liveNobody.add(String.valueOf(r.Id));
            if (mine) mark(String.valueOf(r.Id));
            return cleaned(o, r, mine);
        }

        private void mark(String rid) {
            owned.add(rid);
            owned.add(rid.left(15));
        }

        /** HIST-26: a record is the person's by what it names now: their teacher, or a request linked to nobody from one of their addresses. */
        private Boolean theirsNow(String o, SObject r) {
            if (!OWNED_TEXT.containsKey(o)) return false;
            if (r.get('Teacher__c') == person.Id) return true;
            return o == 'Kvell_Request__c' && r.get('Teacher__c') == null && full.look.addressesLower.contains(senderAddress(r.get('From__c')));
        }

        /** HIST-30, HIST-34: `text` as the erasure leaves it; a mobile of theirs it still holds written another way is noted. */
        private String take(String text) {
            String out = taken(text, full.look);
            for (Found one : otherFormIn(out)) one.kept.add('otherForm');
            return out;
        }

        /** HIST-34: the looks here, of those that have found none yet, that find a mobile written another way in `text`, whose digits are taken out of it once for both. */
        private List<Found> otherFormIn(String text) {
            List<Found> finding = new List<Found>();
            String digits = null;
            for (Found one : looks) {
                if (one.kept.contains('otherForm') || !mayHaveDigits(text, one.look.mobileDigits)) continue;
                if (digits == null) digits = digitsOf(text);
                if (holdsOneOf(digits, one.look.mobileDigits)) finding.add(one);
            }
            return finding;
        }

        /**
         * HIST-30, DATA-83: a field's text as the erasure leaves it. A room's need lines are JSON text: only each line's name is
         * gone through, and the text stays as it was when none changes; text that isn't a list of lines is gone through whole
         * (memoryDoor's inLines).
         */
        private String takeFrom(String field, String text) {
            if (text == null || !field.equalsIgnoreCase(NEEDS)) return take(text);
            Object parsed;
            try {
                parsed = JSON.deserializeUntyped(text);
            } catch (JSONException e) {
                return take(text);
            }
            if (!(parsed instanceof List<Object>)) return take(text);
            List<Object> lines = (List<Object>) parsed;
            for (Object line : lines) if (!(line instanceof Map<String, Object>)) return take(text);
            Boolean changed = false;
            for (Object raw : lines) {
                Map<String, Object> line = (Map<String, Object>) raw;
                if (!(line.get('name') instanceof String)) continue;
                String was = (String) line.get('name');
                String now = take(was);
                if (now.equals(was)) continue;
                line.put('name', now);
                changed = true;
            }
            return changed ? JSON.serialize(lines) : text;
        }

        /** HIST-34: a request linked to nobody that isn't theirs named them in this text. */
        private void namedByNobody(String text) {
            full.kept.add('unknownSender');
            if (own != null && !same(taken(text, own.look), text)) own.kept.add('unknownSender');
        }

        /** The record's text as it is to be saved, holding only what changes; null when nothing does. */
        public SObject cleaned(String o, SObject r, Boolean mine) {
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
            Boolean isOfNobody = !mine && o == 'Kvell_Request__c' && r.get('Teacher__c') == null;
            for (String f : NAMED_IN.get(o)) {
                if (wipe.contains(f)) continue;
                String was = (String) r.get(f);
                String now = takeFrom(f, was);
                if (same(was, now)) continue;
                if (isOfNobody) namedByNobody(was);
                if (out == null) out = r.getSObjectType().newSObject(r.Id);
                // Need lines cut short couldn't be read, so they are never shortened.
                if (f == NEEDS && now.length() > lengthOf(r, f)) throw new KvellDoor.RefusalException(TOO_MUCH);
                out.put(f, KvellText.shorten(now, lengthOf(r, f)));
            }
            return out;
        }

        /**
         * HIST-26, HIST-27: a removed record is the person's when the last teacher its history gave it was them, or it is a
         * request then linked to nobody whose last sender's whole address is one of theirs.
         */
        public void ownedRemoved() {
            for (String rid : followed.keySet()) {
                if (live.contains(rid)) continue; // one that still exists is theirs by what it names now
                Followed f = followed.get(rid);
                if (p18.equals(f.teacher) || (f.o == 'Kvell_Request__c' && blank(f.teacher) && full.look.addressesLower.contains(f.sender))) mark(rid);
            }
        }

        /** HIST-34: a request linked to nobody: now, or last in its history when it was removed (memoryDoor's linkedToNobody). */
        private Boolean linkedToNobody(String rid) {
            if (live.contains(rid)) return liveNobody.contains(rid);
            Followed f = followed.get(rid);
            return f == null || blank(f.teacher);
        }

        /** An entry as it is to be saved, holding only what changes; null when nothing does. Never its date, maker, area, action or group. */
        public Kvell_Change__c rewrittenEntry(Kvell_Change__c e) {
            Kvell_Change__c out = null;
            String label = take(e.Label__c);
            if (!same(label, e.Label__c)) {
                out = new Kvell_Change__c(Id = e.Id);
                out.Label__c = KvellText.shorten(label, 255);
            }
            String fromFile = take(e.From_File__c);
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
         * person's id (their own record, or a record naming them), every piece of something looked for (mayHold, in the
         * stored text: no escape but \u touches a letter or digit), an escape (\u) that might hide one, while no mobile
         * written another way has been found yet, the digits of one (HIST-34), or the id of a record of theirs.
         */
        private Boolean mayChange(String raw) {
            if (raw.contains(p15) || raw.contains('\\u') || mayHold(raw, full.look)) return true;
            if (!otherFormIn(raw).isEmpty()) return true;
            if (owned.isEmpty() || !(raw.contains('Kvell_Absence__c') || raw.contains('Kvell_Request__c') || raw.contains('Kvell_Message__c'))) return false;
            return namesOneOf(raw, owned);
        }

        /**
         * One record of an entry, changed in place (memoryDoor's erase): the person's own record's fields and their own
         * records' text by field name, letter case ignored; then their name, address and mobile in the record's name and
         * the listed fields of its kind, before and after. Nothing else.
         */
        private void rewriteRecord(Object item, Flag f) {
            Map<String, Object> r = valuesOf(item);
            if (r == null) return;
            String o = r.get('o') instanceof String ? (String) r.get('o') : null;
            String rid = idText(r.get('id'));
            Boolean isSelf = 'Kvell_Teacher__c'.equals(o) && p18.equals(rid);
            Boolean ownedHere = !isSelf && o != null && OWNED_TEXT.containsKey(o) && rid != null && owned.contains(rid);
            Set<String> wipe = isSelf ? PERSON_KEYS : ownedHere ? OWNED_KEYS.get(o) : NO_KEYS;
            Set<String> texts = o != null && NAMED_KEYS.containsKey(o) ? NAMED_KEYS.get(o) : NO_KEYS;
            Object name = r.get('name');
            if (isSelf) {
                if (!FORMER.equals(name)) {
                    r.put('name', FORMER);
                    f.changed = true;
                }
            } else if (name instanceof String) {
                String now = take((String) name);
                if (!now.equals(name)) {
                    r.put('name', now);
                    f.changed = true;
                }
            }
            Boolean isOfNobody = !ownedHere && 'Kvell_Request__c'.equals(o) && linkedToNobody(rid);
            rewriteValues(valuesOf(r.get('before')), wipe, texts, isOfNobody, f);
            rewriteValues(valuesOf(r.get('after')), wipe, texts, isOfNobody, f);
        }

        /** Values changed in place, fields matched ignoring letter case: `wipe` emptied, then `texts` taken out, of a request `isOfNobody` too. */
        private void rewriteValues(Map<String, Object> values, Set<String> wipe, Set<String> texts, Boolean isOfNobody, Flag f) {
            if (values == null) return;
            for (String k : new List<String>(values.keySet())) {
                String key = lower(k);
                if (wipe.contains(key) && values.get(k) != null) {
                    values.put(k, null);
                    f.changed = true;
                }
                Object was = values.get(k);
                if (!texts.contains(key) || !(was instanceof String)) continue;
                String now = takeFrom(k, (String) was);
                if (!now.equals(was)) {
                    values.put(k, now);
                    f.changed = true;
                    if (isOfNobody) namedByNobody((String) was);
                }
            }
        }
    }

    private static Integer textLength(String text) {
        return text == null ? 0 : text.length();
    }

    private static Map<String, Integer> lengths = new Map<String, Integer>();

    private static Integer lengthOf(SObject r, String f) {
        String key = String.valueOf(r.getSObjectType()) + '.' + f;
        if (!lengths.containsKey(key)) lengths.put(key, r.getSObjectType().getDescribe().fields.getMap().get(f).getDescribe().getLength());
        return lengths.get(key);
    }

    /**
     * The only code that reads and writes past that person's own permissions (ACCESS-53), once every check has passed:
     * it reads what the locations of the person's jobs hold and writes the fields the class comment lists, and no others. Every query and
     * every save is of all the jobs together (DATA-82), so several cost no more of either than one.
     */
    private without sharing class Eraser {
        /** Each job's, in the order they are told of: the one erased from first. */
        private List<Pile> piles = new List<Pile>();
        private Map<Id, Pile> pileOf = new Map<Id, Pile>(); // by its location
        private Set<Id> places = new Set<Id>();
        private Set<Id> jobs = new Set<Id>();
        /** Whether what the first job alone held is to be looked for apart (Pile.own). */
        private Boolean ownToo = false;
        /** History entries read the first time (rows kept for the second read). */
        private Integer entries = 0;
        /** Object -> its records as they are to be saved, holding only what changes. */
        private Map<String, List<SObject>> changes = new Map<String, List<SObject>>();
        private List<Kvell_Change__c> pending = new List<Kvell_Change__c>();
        private Integer pendingChars = 0;
        private Integer rewritten = 0;
        // The quick look's LIKE patterns for text Salesforce can search; every one is used, a spare repeating the first.
        private String l0;
        private String l1;
        private String l2;
        private String l3;
        private String l4;
        private String l5;
        // HIST-31: the history is read in batches, oldest first, each starting where the last ended: at the second the
        // last entry read was saved in, past the entries of that second already read (no OFFSET, no comparing ids).
        private Datetime pageAt;
        private Set<Id> pageDone = new Set<Id>();
        private Boolean pageEnd = false;
        private Integer pageSize = FIRST_BATCH;
        /** Heap reckoned for one entry of the next batch, from the last; 0 before the first. */
        private Integer pageRow = 0;
        /** Queries this read of the history may still make. */
        private Integer pageQueries = 0;

        public Eraser() {}

        public Eraser(List<Kvell_Teacher__c> theirs, Boolean ownToo) {
            this.ownToo = ownToo;
            for (Kvell_Teacher__c t : theirs) {
                Pile p = new Pile(t);
                piles.add(p);
                pileOf.put(p.place, p);
                places.add(p.place);
                jobs.add(t.Id);
            }
        }

        public List<Pile> eachJob() {
            return piles;
        }

        /**
         * The names to take out of the access records, which are the whole center's: those looked for at every one of the locations (DATA-82).
         * One left at any of them, since another there has it, is left there too, as is a longer name that holds it at any.
         */
        public NamesOut namesLookedFor() {
            if (piles.size() == 1) return new NamesOut(piles[0].full.look);
            Look everywhere = new Look();
            for (NameLook n : piles[0].full.look.names) {
                NameLook both = new NameLook();
                both.name = n.name;
                both.words = n.words;
                Boolean isEverywhere = true;
                for (Pile p : piles) {
                    NameLook here = null;
                    for (NameLook one : p.full.look.names) if (here == null && one.name.equals(n.name)) here = one;
                    if (here == null) isEverywhere = false;
                    else both.shields.addAll(here.shields);
                }
                if (!isEverywhere) continue;
                everywhere.names.add(both);
                everywhere.piece(both.name);
            }
            return new NamesOut(everywhere);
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

        // ---------- reading the history (HIST-31) ----------

        /** A read of the history from its start, with `queries` to spend. */
        private void startPages(Integer queries) {
            pageAt = null;
            pageDone = new Set<Id>();
            pageEnd = false;
            pageSize = FIRST_BATCH;
            pageRow = 0;
            pageQueries = queries;
        }

        /**
         * The next batch of the history at these locations, oldest first, at most `cap` entries; empty at its end. The first
         * batch is FIRST_BATCH entries; each after it as many as fit in half the heap, with what is held counted, at
         * twice what an entry of the batch before took. Refused (TOO_MUCH) when the heap or the queries left can't hold one.
         */
        private List<Kvell_Change__c> nextPage(Integer cap) {
            if (pageEnd) return new List<Kvell_Change__c>();
            if (pageRow > 0) {
                Integer heapRoom = Limits.getLimitHeapSize() / 10 * BATCH_TENTHS - Limits.getHeapSize();
                if (heapRoom < pageRow) throw new KvellDoor.RefusalException(TOO_MUCH);
                pageSize = Math.min(MOST_BATCH, heapRoom / pageRow);
            }
            if (pageQueries <= 0) throw new KvellDoor.RefusalException(TOO_MUCH);
            pageQueries--;
            Integer most = Math.max(1, Math.min(pageSize, cap));
            Datetime at = pageAt;
            Set<Id> readAt = pageDone;
            Integer heapBefore = Limits.getHeapSize();
            List<Kvell_Change__c> page;
            if (at == null) {
                page = [
                    SELECT Id, Center__c, CreatedDate, Label__c, From_File__c, Records__c FROM Kvell_Change__c
                    WHERE Center__c IN :places WITH SYSTEM_MODE ORDER BY CreatedDate, Id LIMIT :most
                ];
            } else {
                page = [
                    SELECT Id, Center__c, CreatedDate, Label__c, From_File__c, Records__c FROM Kvell_Change__c
                    WHERE Center__c IN :places AND CreatedDate >= :at AND Id NOT IN :readAt WITH SYSTEM_MODE ORDER BY CreatedDate, Id LIMIT :most
                ];
            }
            if (page.size() < most) pageEnd = true;
            if (page.isEmpty()) return page;
            mostHeap = Math.max(mostHeap, Limits.getHeapSize());
            Integer bytes = Limits.getHeapSize() - heapBefore;
            Integer chars = 0;
            for (Kvell_Change__c e : page) {
                chars += textLength(e.Records__c) + textLength(e.Label__c) + textLength(e.From_File__c);
                if (pageAt == null || e.CreatedDate != pageAt) {
                    pageAt = e.CreatedDate;
                    pageDone = new Set<Id>();
                }
                pageDone.add(e.Id);
            }
            pageRow = Math.max(LEAST_ROW, Math.max(bytes, chars) / page.size() * 2);
            return page;
        }

        // ---------- finding what changes ----------

        public void plan() {
            learn();
            ended('history read');
            Integer most = room() + 1;
            Integer read = 0;
            for (List<Kvell_Teacher__c> chunk : [
                SELECT Id, Center__c, Name, Email__c, Mobile__c FROM Kvell_Teacher__c WHERE Center__c IN :places AND Id NOT IN :jobs WITH SYSTEM_MODE LIMIT :most
            ]) {
                for (Kvell_Teacher__c o : chunk) pileOf.get(o.Center__c).others.add(o);
                read += chunk.size();
            }
            readWithin(read, most);
            // HIST-34: rooms, programs and age groups each in their order (as the screens read them, by id).
            most = room() + 1;
            read = 0;
            for (List<Kvell_Room__c> chunk : [SELECT Id, Center__c, Name, Needs__c FROM Kvell_Room__c WHERE Center__c IN :places WITH SYSTEM_MODE ORDER BY Id LIMIT :most]) {
                for (Kvell_Room__c r : chunk) pileOf.get(r.Center__c).rooms.add(r);
                read += chunk.size();
            }
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Program__c> chunk : [SELECT Id, Center__c, Name, Place__c FROM Kvell_Program__c WHERE Center__c IN :places WITH SYSTEM_MODE ORDER BY Id LIMIT :most]) {
                for (Kvell_Program__c p : chunk) pileOf.get(p.Center__c).programs.add(p);
                read += chunk.size();
            }
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Age_Group__c> chunk : [SELECT Id, Center__c, Name FROM Kvell_Age_Group__c WHERE Center__c IN :places WITH SYSTEM_MODE ORDER BY Id LIMIT :most]) {
                for (Kvell_Age_Group__c g : chunk) pileOf.get(g.Center__c).ageGroups.add(g);
                read += chunk.size();
            }
            readWithin(read, most);
            // Every history is read by now: what was theirs at any of the jobs is looked for at each.
            Held known = new Held();
            for (Pile p : piles) p.tell(known);
            for (Pile p : piles) p.lookAt(known, ownToo && p === piles[0]);
            ended('what is looked for');
            likePatterns();
            gather();
            for (Pile p : piles) p.ownedRemoved();
            ended('records looked through');
        }

        /**
         * LIKE patterns: one for each thing looked for at any location (LIKE ignores letter case), '%' for any text when there are more
         * than six or one has no piece, and when nothing is looked for, the person's own id, which no text holds.
         */
        private void likePatterns() {
            Set<String> wanted = new Set<String>();
            Boolean anywhere = false;
            for (Pile p : piles) {
                wanted.addAll(p.full.look.likes);
                if (p.full.look.anywhere) anywhere = true;
            }
            List<String> likes = new List<String>(wanted);
            if (likes.isEmpty()) likes.add('%' + String.valueOf(piles[0].person.Id) + '%');
            else if (anywhere || likes.size() > 6 || likes.contains('%')) likes = new List<String>{ '%' };
            while (likes.size() < 6) likes.add(likes[0]);
            l0 = likes[0];
            l1 = likes[1];
            l2 = likes[2];
            l3 = likes[3];
            l4 = likes[4];
            l5 = likes[5];
        }

        /**
         * The first read of the history at every one of their locations, oldest first: every teacher's earlier names, addresses and mobiles
         * (heldBy), every name a room, program or age group had (placeNamesBefore), and what the history last gave each
         * request, and each absence and message that was the person's (lastHeld). It may spend half the queries left but
         * QUERIES_KEPT, so the second read can spend as many.
         */
        private void learn() {
            Integer after = QUERIES_KEPT + (KvellAccessStore.movedOver() ? QUERIES_ACCESS : KvellMove.queriesToTakeOut());
            startPages(Math.max(1, (Limits.getLimitQueries() - Limits.getQueries() - after) / 2));
            while (true) {
                List<Kvell_Change__c> page = nextPage(MOST_ENTRIES + 1 - entries);
                if (page.isEmpty()) break;
                entries += page.size();
                if (entries > MOST_ENTRIES) throw new KvellDoor.RefusalException(TOO_MUCH);
                for (Integer i = 0; i < page.size(); i++) {
                    pileOf.get(page[i].Center__c).learnFrom(page[i].Records__c);
                    page[i] = null; // each entry let go once read
                    Integer followed = 0;
                    for (Pile p : piles) followed += p.followed.size();
                    if (followed > MOST_FOLLOWED) throw new KvellDoor.RefusalException(TOO_MUCH);
                    guard();
                }
            }
            // The second read must fit too.
            if (Limits.getQueryRows() + entries + ROWS_SPARE > Limits.getLimitQueryRows()) throw new KvellDoor.RefusalException(TOO_MUCH);
        }

        /** The records outside the history that change: the person's own, and those whose listed text names them. */
        private void gather() {
            Boolean searching = false;
            // Every teacher here when text is searched, so all their messages and requests are read; else none.
            Set<Id> scanned = new Set<Id>();
            Set<Id> followedAbsences = new Set<Id>();
            Set<Id> followedRequests = new Set<Id>();
            Set<Id> followedMessages = new Set<Id>();
            for (Pile p : piles) {
                if (p.full.look.searching()) {
                    searching = true;
                    scanned.add(p.person.Id);
                    for (Kvell_Teacher__c o : p.others) scanned.add(o.Id);
                }
                followedAbsences.addAll(p.followedOf('Kvell_Absence__c'));
                followedRequests.addAll(p.followedOf('Kvell_Request__c'));
                followedMessages.addAll(p.followedOf('Kvell_Message__c'));
            }
            Integer most = room() + 1;
            Integer read = 0;
            for (List<Kvell_Absence__c> chunk : [
                SELECT Id, Teacher__c, Teacher__r.Center__c, Reason__c FROM Kvell_Absence__c
                WHERE Teacher__r.Center__c IN :places AND (Teacher__c IN :jobs OR Id IN :followedAbsences
                    OR Reason__c LIKE :l0 OR Reason__c LIKE :l1 OR Reason__c LIKE :l2 OR Reason__c LIKE :l3 OR Reason__c LIKE :l4 OR Reason__c LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Absence__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Request__c> chunk : [
                SELECT Id, Center__c, Teacher__c, Text__c, From__c, Kind__c FROM Kvell_Request__c
                WHERE Center__c IN :places AND (Teacher__c IN :jobs OR Teacher__c = null OR Id IN :followedRequests OR Teacher__c IN :scanned)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Request__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Message__c> chunk : [
                SELECT Id, Teacher__c, Teacher__r.Center__c, Status__c, Subject__c, Body__c, Kvell_Text__c, Before__c, Result__c FROM Kvell_Message__c
                WHERE Teacher__r.Center__c IN :places AND (Teacher__c IN :jobs OR Id IN :followedMessages OR Teacher__c IN :scanned)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Message__c', chunk);
            readWithin(read, most);
            if (!searching) return;
            for (Pile p : piles) {
                through('Kvell_Room__c', p.rooms);
                through('Kvell_Program__c', p.programs);
                through('Kvell_Age_Group__c', p.ageGroups);
            }
            most = room() + 1;
            read = 0;
            for (List<Kvell_Message_Template__c> chunk : [
                SELECT Id, Center__c, Name, Subject__c, Body__c FROM Kvell_Message_Template__c WHERE Center__c IN :places WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Message_Template__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Override__c> chunk : [
                SELECT Id, Room__r.Center__c, Note__c FROM Kvell_Override__c
                WHERE Room__r.Center__c IN :places AND (Note__c LIKE :l0 OR Note__c LIKE :l1 OR Note__c LIKE :l2 OR Note__c LIKE :l3 OR Note__c LIKE :l4 OR Note__c LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Override__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Special_Day__c> chunk : [
                SELECT Id, Center__c, Name, From_Calendar__c FROM Kvell_Special_Day__c
                WHERE Center__c IN :places AND (Name LIKE :l0 OR Name LIKE :l1 OR Name LIKE :l2 OR Name LIKE :l3 OR Name LIKE :l4 OR Name LIKE :l5
                    OR From_Calendar__c LIKE :l0 OR From_Calendar__c LIKE :l1 OR From_Calendar__c LIKE :l2 OR From_Calendar__c LIKE :l3
                    OR From_Calendar__c LIKE :l4 OR From_Calendar__c LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Special_Day__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Meeting__c> chunk : [
                SELECT Id, Teacher__r.Center__c, Label__c FROM Kvell_Meeting__c
                WHERE Teacher__r.Center__c IN :places AND (Label__c LIKE :l0 OR Label__c LIKE :l1 OR Label__c LIKE :l2 OR Label__c LIKE :l3 OR Label__c LIKE :l4 OR Label__c LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Meeting__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Daily_Count__c> chunk : [
                SELECT Id, Room__r.Center__c, Source__c FROM Kvell_Daily_Count__c
                WHERE Room__r.Center__c IN :places AND (Source__c LIKE :l0 OR Source__c LIKE :l1 OR Source__c LIKE :l2 OR Source__c LIKE :l3 OR Source__c LIKE :l4 OR Source__c LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Daily_Count__c', chunk);
            readWithin(read, most);
            most = room() + 1;
            read = 0;
            for (List<Kvell_Calendar_Event__c> chunk : [
                SELECT Id, Center__c, Name FROM Kvell_Calendar_Event__c
                WHERE Center__c IN :places AND (Name LIKE :l0 OR Name LIKE :l1 OR Name LIKE :l2 OR Name LIKE :l3 OR Name LIKE :l4 OR Name LIKE :l5)
                WITH SYSTEM_MODE LIMIT :most
            ]) read += through('Kvell_Calendar_Event__c', chunk);
            readWithin(read, most);
            through('Kvell_Center__c', [SELECT Id, Center_Contact__c FROM Kvell_Center__c WHERE Id IN :places WITH SYSTEM_MODE]);
            // The support log names no location: its lines are looked through wherever their place may name the person,
            // and every line of suspicious mail, whose detail holds a sender's address (HIST-27).
            most = room() + 1;
            read = 0;
            for (List<Kvell_Support_Log__c> chunk : [
                SELECT Id, Where__c, Detail__c FROM Kvell_Support_Log__c
                WHERE Where__c LIKE :l0 OR Where__c LIKE :l1 OR Where__c LIKE :l2 OR Where__c LIKE :l3 OR Where__c LIKE :l4 OR Where__c LIKE :l5
                    OR Where__c = :SUSPICIOUS_WHERE
                WITH SYSTEM_MODE LIMIT :most
            ]) read += throughLog(chunk);
            readWithin(read, most);
        }

        /** Records of one kind gone through, each as its own location has it. Answers how many. */
        private Integer through(String o, List<SObject> chunk) {
            for (SObject r : chunk) {
                SObject c = pileOf.get(placeOf(o, r)).through(o, r);
                if (c != null) change(o, c);
            }
            guard();
            return chunk.size();
        }

        /** Lines of the support log, which name no location: what is looked for at any of them is taken out. It is no text an admin reads (HIST-34). */
        private Integer throughLog(List<Kvell_Support_Log__c> chunk) {
            for (Kvell_Support_Log__c line : chunk) {
                Kvell_Support_Log__c out = null;
                for (String f : SUPPORT_FIELDS) {
                    String was = (String) line.get(f);
                    String now = was;
                    for (Pile p : piles) now = taken(now, p.full.look);
                    if (same(was, now)) continue;
                    if (out == null) out = new Kvell_Support_Log__c(Id = line.Id);
                    out.put(f, KvellText.shorten(now, lengthOf(line, f)));
                }
                if (out != null) change('Kvell_Support_Log__c', out);
            }
            guard();
            return chunk.size();
        }

        private void change(String o, SObject record) {
            if (!changes.containsKey(o)) changes.put(o, new List<SObject>());
            changes.get(o).add(record);
            if (changes.get(o).size() > MOST_OTHERS) throw new KvellDoor.RefusalException(TOO_MUCH);
        }

        /** The location a record read here is of: its own, or its teacher's or room's. */
        private Id placeOf(String o, SObject r) {
            if (o == 'Kvell_Center__c') return r.Id;
            if (o == 'Kvell_Absence__c' || o == 'Kvell_Message__c' || o == 'Kvell_Meeting__c') return (Id) r.getSObject('Teacher__r').get('Center__c');
            if (o == 'Kvell_Override__c' || o == 'Kvell_Daily_Count__c') return (Id) r.getSObject('Room__r').get('Center__c');
            return (Id) r.get('Center__c');
        }

        // ---------- writing it ----------

        public void write() {
            rewriteHistory();
            ended('history rewritten');
            Integer written = 3 * piles.size(); // each job's record, its new entry and what says it is joined, and the records outside the history
            for (List<SObject> rows : changes.values()) written += rows.size();
            if (rewritten + written > MOST_WRITTEN || Limits.getDmlRows() + written > Limits.getLimitDmlRows()) throw new KvellDoor.RefusalException(TOO_MUCH);
            guard();
            List<Kvell_Teacher__c> cards = new List<Kvell_Teacher__c>();
            for (Pile p : piles) {
                cards.add(new Kvell_Teacher__c(
                    Id = p.person.Id, Name = FORMER, Email__c = null, Mobile__c = null, Employee_Number__c = null, Preferred_Channel__c = null,
                    Erased__c = true
                ));
            }
            update as system cards;
            for (String o : changes.keySet()) {
                List<SObject> rows = changes.get(o);
                if (!rows.isEmpty()) update as system rows;
            }
        }

        /**
         * HIST-27: the second read of the history, oldest first, in batches as the first (any entry added since
         * included), each entry that changes rewritten and saved together, 200 at most or about a megabyte of text.
         */
        private void rewriteHistory() {
            // As many as the first read found, and any added since, while rows are left (one more tells there are more).
            Integer cap = Math.max(0, Math.min(MOST_ENTRIES, Limits.getLimitQueryRows() - Limits.getQueryRows() - ROWS_SPARE));
            Integer read = 0;
            startPages(Math.max(1, Limits.getLimitQueries() - Limits.getQueries() - QUERIES_AFTER));
            while (true) {
                List<Kvell_Change__c> page = nextPage(cap + 1 - read);
                if (page.isEmpty()) break;
                read += page.size();
                if (read > cap) throw new KvellDoor.RefusalException(TOO_MUCH);
                for (Integer i = 0; i < page.size(); i++) {
                    Kvell_Change__c r = pileOf.get(page[i].Center__c).rewrittenEntry(page[i]);
                    page[i] = null; // each entry let go once gone through
                    if (r != null) {
                        pending.add(r);
                        pendingChars += textLength(r.Records__c) + textLength(r.Label__c) + textLength(r.From_File__c);
                        rewritten++;
                        if (rewritten > MOST_REWRITTEN) throw new KvellDoor.RefusalException(TOO_MUCH);
                        if (pending.size() >= AT_ONCE || pendingChars >= PENDING_CHARS) flush();
                    }
                    guard();
                }
            }
            queriesRead = Limits.getQueries();
            flush();
        }

        private void flush() {
            if (pending.isEmpty()) return;
            if (Limits.getDmlStatements() + SAVES_KEPT > Limits.getLimitDmlStatements()) throw new KvellDoor.RefusalException(TOO_MUCH);
            update as system pending;
            pending = new List<Kvell_Change__c>();
            pendingChars = 0;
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
