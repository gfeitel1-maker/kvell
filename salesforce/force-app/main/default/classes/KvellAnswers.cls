/**
 * Kvell's answers in one place, for the door (KvellDoor), the connector (KvellApi) and the
 * screens' Apex (KvellController): the refusal for someone without access, a refusal a screen can
 * show, a problem Kvell can't explain kept under a support code (HIST-10, API-16), and the
 * center's words for a term (D48). An answer that isn't a success is { ok: false, kind, message }.
 * It reads and writes as the signed-in admin (user mode, with sharing).
 */
public with sharing class KvellAnswers {
    public static final String NO_ACCESS =
        'You don\'t have access to Kvell. Ask your Salesforce administrator for the Kvell Admin permission set.';
    /** ACT-7 (D170): a save naming a record someone else removed, the same in every version. */
    public static final String REMOVED_SINCE = 'That was removed by someone else. Nothing was saved.';

    /**
     * What a refused save says (ACT-7): Salesforce's own words (a validation rule's, not its wrapper),
     * except a record removed, known by its status code, never by Salesforce's English (D170).
     */
    public static String refusedSave(DmlException e) {
        return e.getDmlType(0) == StatusCode.ENTITY_IS_DELETED ? REMOVED_SINCE : e.getDmlMessage(0);
    }

    /** A code's characters, which can't be mistaken for one another: no 0/O, 1/I/L, 2/Z, 5/S, 8/B. */
    public static final String CODE_CHARACTERS = '34679ACDEFGHJKMNPQRTUVWXY';
    @TestVisible
    private static final Integer LOGS_PER_HOUR = 50;

    /** The singular each plural the door says is made from. */
    private static final Map<String, String> SINGULAR_OF = new Map<String, String>{ 'teachers' => 'teacher', 'rooms' => 'room', 'locations' => 'location', 'messages' => 'message' };
    private static final Set<String> VOWELS = new Set<String>{ 'a', 'e', 'i', 'o', 'u' };
    private static final List<String> A_BEFORE = new List<String>{ 'unani', 'uni', 'usu', 'use', 'usa', 'ute', 'uti', 'uran', 'ure', 'euro', 'eu', 'ewe', 'uk', 'once', 'one' };
    private static Map<String, Object> centerWords;
    private static Id wordsOf; // the location whose words are used
    private static Map<String, Object> sentWords = new Map<String, Object>();

    // ---------- answers ----------

    /** { ok: false, kind, message }. */
    public static Map<String, Object> answer(String kind, String message) {
        return new Map<String, Object>{ 'ok' => false, 'kind' => kind, 'message' => message };
    }

    /** A refusal in plain words: nothing was done. */
    public static Map<String, Object> refused(String message) {
        return answer('refused', message);
    }

    /**
     * Salesforce refusing the person's access, in any of the ways it says so. A query in user mode of
     * an object the person can't read says the object "is not supported" (seen in Kvell's org).
     */
    public static Boolean isAccess(Exception e) {
        return e instanceof SecurityException || e instanceof System.NoAccessException
            || (e instanceof QueryException && (e.getMessage().containsIgnoreCase('access') || e.getMessage().containsIgnoreCase('is not supported')))
            // A save "as user" the person has no permission for: "DML operation DELETE not allowed on Kvell_Room__c".
            || (e instanceof TypeException && Pattern.matches('DML operation \\w+ not allowed on .+', e.getMessage()));
    }

    /** A refusal the screen can show: without setMessage, getMessage() hides the text in tests. */
    public static AuraHandledException refusal(String message) {
        AuraHandledException e = new AuraHandledException(message);
        e.setMessage(message);
        return e;
    }

    /**
     * A problem Kvell can't explain, kept under a support code: { ok: false, kind: 'problem', code,
     * message }, the message being what didn't happen with the code at the end (HIST-10, API-16).
     */
    public static Map<String, Object> problem(String doing, Exception e, String what) {
        String code = supportCode(doing, e);
        return new Map<String, Object>{
            'ok' => false, 'kind' => 'problem', 'code' => code,
            'message' => what + ' Please try again. For support: ' + code + '.'
        };
    }

    /** A six-character code ("K7Q-4MX"), of characters that can't be mistaken for one another. */
    private static String newCode() {
        String code = '';
        for (Integer i = 0; i < 6; i++) {
            Integer at = Math.mod(Math.mod(Crypto.getRandomInteger(), CODE_CHARACTERS.length()) + CODE_CHARACTERS.length(), CODE_CHARACTERS.length());
            code += CODE_CHARACTERS.substring(at, at + 1) + (i == 2 ? '-' : '');
        }
        return code;
    }

    /** supportLine: how many lines of each kind the last hour holds, counted once a transaction and kept up here. */
    private static Map<String, Integer> linesThisHour = new Map<String, Integer>();

    /**
     * A support-log line holding only the words given, never an exception's message or stack trace (which
     * can carry what was being handled: a key, an email's text, the code's own names), at most `most` lines
     * of this kind an hour. The last hour is counted once a transaction, so a run of mail costs one query.
     */
    public static String supportLine(String doing, String detail, Integer most) {
        String code = newCode();
        String place = KvellText.shorten(doing, 255);
        try {
            if (!linesThisHour.containsKey(place)) {
                Datetime hourAgo = Datetime.now().addHours(-1);
                linesThisHour.put(place, [SELECT COUNT() FROM Kvell_Support_Log__c WHERE Where__c = :place AND CreatedDate >= :hourAgo WITH USER_MODE]);
            }
            if (linesThisHour.get(place) < most) {
                insert as user new Kvell_Support_Log__c(Code__c = code, Where__c = place, Detail__c = KvellText.shorten(detail, 32768));
                linesThisHour.put(place, linesThisHour.get(place) + 1);
            }
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'Kvell support log not kept: ' + e.getTypeName());
        }
        return code;
    }

    /**
     * A six-character code ("K7Q-4MX") with the problem kept under it in the support log, after any
     * rollback so the log stays (at most 50 a person an hour, so a loop can't fill the org). The
     * code is returned even when the log couldn't be kept, so the admin always has something to pass on.
     * HIST-10: as supportLine, only fixed words are kept: the kind of problem and where in Kvell's code it
     * happened, never its message or stack trace, which can hold what someone typed.
     */
    public static String supportCode(String doing, Exception problem) {
        String code = newCode();
        try {
            Datetime hourAgo = Datetime.now().addHours(-1);
            Id me = UserInfo.getUserId();
            Integer lately = [SELECT COUNT() FROM Kvell_Support_Log__c WHERE CreatedById = :me AND CreatedDate >= :hourAgo WITH USER_MODE];
            if (lately < LOGS_PER_HOUR) {
                insert as user new Kvell_Support_Log__c(
                    Code__c = code, Where__c = KvellText.shorten(doing, 255),
                    Detail__c = problem.getTypeName() + placeOf(problem)
                );
            }
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'Kvell support log not kept: ' + e.getTypeName());
        }
        return code;
    }

    /** HIST-10: " at Class.KvellDoor.apply: line 12, column 1", the first line of Kvell's code only, or nothing. */
    private static String placeOf(Exception problem) {
        String trace = problem.getStackTraceString();
        String first = String.isBlank(trace) ? '' : trace.split('\n')[0].trim();
        return Pattern.matches('(Class|Trigger)\\.[A-Za-z0-9_.]+: line \\d+, column \\d+', first) ? ' at ' + first : '';
    }

    // ---------- the center's words ----------

    /** The location whose words are used from here on (D119); none: the only one's, or Kvell's own when there are several. */
    public static void at(Id location) {
        if (location != wordsOf) centerWords = null;
        wordsOf = location;
    }

    /** The words a screen sent with a change, used only for a term the center record has no word for. */
    public static void wordsSent(Map<String, Object> words) {
        sentWords = words == null ? new Map<String, Object>() : words;
    }

    /**
     * The center's word for a term (D48), read from the center record once a request; else the word
     * a screen sent; else Kvell's own. Unreadable words are Kvell's own. A plural neither has is made
     * from its own singular, as the screens make it (KIND-13).
     */
    public static String word(String key, String fallback) {
        String held = wordIn(heldWords(), key);
        if (held != null) return held;
        String sent = wordIn(sentWords, key);
        return sent != null ? sent : fallback;
    }

    /** `word`, with "a" or "an" before it, as the screens' aWord. */
    public static String aWord(String key, String fallback) {
        return withA(word(key, fallback));
    }

    /** "a" or "an" before a word: starts said like "you" or "won" take "a" though spelled with a vowel (kvellWords' A_BEFORE). */
    @TestVisible
    private static String withA(String word) {
        String low = word.toLowerCase('en_US');
        Boolean an = VOWELS.contains(low.left(1));
        for (String start : A_BEFORE) if (low.startsWith(start)) an = false;
        return (an ? 'an ' : 'a ') + word;
    }

    /** A word with its first letter a capital. */
    public static String capital(String word) {
        return word.left(1).toUpperCase('en_US') + word.substring(1);
    }

    /** A word in the plural by English spelling, as kvellWords' pluralOf. */
    @TestVisible
    private static String pluralOf(String term) {
        String low = term.toLowerCase('en_US');
        if (low.endsWith('s') || low.endsWith('x') || low.endsWith('z') || low.endsWith('ch') || low.endsWith('sh')) return term + 'es';
        if (low.length() > 1 && low.endsWith('y') && !VOWELS.contains(low.substring(low.length() - 2, low.length() - 1))) return term.left(term.length() - 1) + 'ies';
        return term + 's';
    }

    private static String wordIn(Map<String, Object> words, String key) {
        String own = ownIn(words, key);
        if (own != null) return own;
        String singular = SINGULAR_OF.get(key);
        String one = singular == null ? null : ownIn(words, singular);
        return one == null ? null : pluralOf(one);
    }

    private static String ownIn(Map<String, Object> words, String key) {
        Object custom = words.get(key);
        return custom instanceof String && String.isNotBlank((String) custom) ? ((String) custom).trim() : null;
    }

    private static Map<String, Object> heldWords() {
        if (centerWords == null) {
            centerWords = new Map<String, Object>();
            Id whose = wordsOf;
            if (KvellAccessStore.movedOver()) {
                // Only the words of a location the access question opens; of none, Kvell's own.
                if (whose == null) whose = KvellLocations.only(KvellLocations.all())?.Id;
                if (KvellLocations.isRefused(whose)) return centerWords;
            }
            // Someone who can't read the center gets Salesforce's refusal, answered as no access (isAccess).
            List<Kvell_Center__c> centers = whose == null
                ? [SELECT Words__c FROM Kvell_Center__c WITH USER_MODE LIMIT 2]
                : [SELECT Words__c FROM Kvell_Center__c WHERE Id = :whose WITH USER_MODE];
            try {
                if (centers.size() == 1 && String.isNotBlank(centers[0].Words__c)) centerWords = (Map<String, Object>) JSON.deserializeUntyped(centers[0].Words__c);
            } catch (Exception e) {
                centerWords = new Map<String, Object>(); // unreadable words: Kvell's own
            }
        }
        return centerWords;
    }

    /** Forgets the words read, so a test can change the center's words within one test. */
    @TestVisible
    private static void forgetWords() {
        centerWords = null;
        sentWords = new Map<String, Object>();
    }
}
