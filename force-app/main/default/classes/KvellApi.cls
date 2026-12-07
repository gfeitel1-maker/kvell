/**
 * Kvell's connector door (docs/protocol/api.md, API): the screens' own reads and their one door for
 * changes (KvellDoor), over Salesforce's REST, so an assistant or a command line acts as the
 * signed-in admin with exactly their access (user mode, with sharing). Nothing here plans a day or
 * drafts a message: the connector runs the screens' own JavaScript for that, so an action through
 * it leaves exactly what the same action on a screen leaves.
 *
 * Kvell, not the assistant, decides what needs the admin's yes: sending messages (it can't be taken
 * back) and a change that saves more than a few records answer first with what they would do and a
 * one-time code; they happen only when the same code comes back within 5 minutes and nothing changed
 * since. Every answer is { ok: true, ... } or { ok: false, kind, message }, kind being 'refused',
 * 'changed', 'problem' (with a support code) or 'ask'; kinds are never told apart by their words.
 */
@RestResource(urlMapping='/kvell/v1/*')
global with sharing class KvellApi {
    /** A change saving more records than this asks first (API-14). */
    private static final Integer MANY = 5;
    /** How long a yes stays good. */
    private static final Integer CONFIRM_MINUTES = 5;
    // As support codes: characters that can't be mistaken for one another (no 0/O, 1/I/L, 2/Z, 5/S, 8/B).
    private static final String CODE_CHARACTERS = '34679ACDEFGHJKMNPQRTUVWXY';
    private static final Integer LOGS_PER_HOUR = 50;

    /** What the connector may change, and how: everything else is refused (API-9). */
    private static final Map<String, Set<String>> ALLOWED = new Map<String, Set<String>>{
        'create' => new Set<String>{ 'Kvell_Absence__c', 'Kvell_Message__c' },
        'update' => new Set<String>{ 'Kvell_Request__c', 'Kvell_Message__c' },
        'delete' => new Set<String>{ 'Kvell_Cover__c' }
    };
    private static final Set<String> DRAFT_STATUSES = new Set<String>{ 'Draft', 'Discarded' };

    private static final String NO_ACCESS =
        'You don\'t have access to Kvell. Ask your Salesforce administrator for the Kvell Admin permission set.';

    @TestVisible
    private static Boolean failInTest = false; // lets a test meet a problem Kvell can't explain
    @TestVisible
    private static Long minuteInTest = null; // lets a test move the clock on past a yes's 5 minutes
    @TestVisible
    private static String keyInTest = 'test'; // a test's stand-in for the signed-in session

    private static Map<String, Object> centerWords;

    // ---------- the two doors ----------

    /** Reads: /kvell/v1/center?from=&to= and /kvell/v1/history?day=&area=. */
    @HttpGet
    global static void read() {
        respond(handleGet(RestContext.request));
    }

    /** Changes: { action: 'change', change, confirm? } or { action: 'send', ids, confirm? }. */
    @HttpPost
    global static void act() {
        respond(handlePost(RestContext.request));
    }

    @TestVisible
    private static Map<String, Object> handleGet(RestRequest req) {
        String what = resourceOf(req);
        try {
            if (Test.isRunningTest() && failInTest) throw new NullPointerException();
            if (what == 'center') return center(req.params.get('from'), req.params.get('to'));
            if (what == 'history') return history(req.params.get('day'), req.params.get('area'));
            return refused('Kvell\'s connector has nothing called "' + what + '" to read.');
        } catch (AuraHandledException e) {
            return refused(e.getMessage());
        } catch (Exception e) {
            if (isAccess(e)) return refused(NO_ACCESS);
            return problem('Reading ' + what, e, 'Kvell couldn\'t read that, and nothing was changed.');
        }
    }

    @TestVisible
    private static Map<String, Object> handlePost(RestRequest req) {
        Map<String, Object> body;
        try {
            body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
        } catch (Exception e) {
            return refused('Kvell couldn\'t read that request, so nothing was done.');
        }
        String action = body.get('action') instanceof String ? (String) body.get('action') : '';
        try {
            if (Test.isRunningTest() && failInTest) throw new NullPointerException();
            if (action == 'change') return change(body);
            if (action == 'send') return send(body);
            return refused('Kvell\'s connector can\'t do "' + action + '".');
        } catch (AuraHandledException e) {
            return refused(e.getMessage());
        } catch (Exception e) {
            if (isAccess(e)) return refused(NO_ACCESS);
            return problem('Connector: ' + action, e, 'Something went wrong, and nothing was done.');
        }
    }

    // ---------- reads ----------

    /**
     * The screens' own read (KvellController.loadCenter, user mode), which reads Salesforce's time
     * first and answers it with the records (HIST-3), so a change made from it carries when it was read. An absence's
     * reason and a request's own words never leave Salesforce this way (API-6, D25).
     */
    private static Map<String, Object> center(String fromText, String toText) {
        Date fromDate = dateOf(fromText);
        Date toDate = dateOf(toText);
        Map<String, Object> loaded = KvellController.loadCenter(fromDate, toDate);
        Map<String, List<SObject>> records = (Map<String, List<SObject>>) loaded.get('records');
        for (SObject a : records.get('absences')) a.put('Reason__c', null);
        for (SObject r : records.get('requests')) r.put('Text__c', null);
        return new Map<String, Object>{ 'ok' => true, 'now' => loaded.get('now'), 'me' => loaded.get('me'), 'records' => records };
    }

    private static Map<String, Object> history(String day, String area) {
        Map<String, Object> found = KvellController.loadHistory(day, area);
        found.put('ok', true);
        return found;
    }

    private static Date dateOf(String text) {
        if (String.isBlank(text) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}', text)) {
            throw refusal('Choose a date range of up to two months.');
        }
        try {
            return Date.valueOf(text);
        } catch (Exception e) {
            throw refusal('Choose a date range of up to two months.');
        }
    }

    // ---------- changes ----------

    /**
     * A change in the screens' own shape, sent to Kvell's one door exactly as a screen sends it
     * (KvellDoor.apply): the same checks, history, refusals and support codes (API-8). Only the
     * changes the connector offers are taken (API-9); a big one asks first (API-14).
     */
    private static Map<String, Object> change(Map<String, Object> body) {
        if (!(body.get('change') instanceof Map<String, Object>)) return refused('Kvell couldn\'t read that change, so nothing was done.');
        Map<String, Object> change = (Map<String, Object>) body.get('change');
        if (change.get('undo') != null) return refused('Undo isn\'t offered through the connector. Use Undo on Kvell\'s own screen.');
        List<Object> steps = change.get('steps') instanceof List<Object> ? (List<Object>) change.get('steps') : new List<Object>();
        String notAllowed = notAllowed(steps);
        if (notAllowed != null) return refused(notAllowed);
        if (steps.size() > MANY && !draftsOnly(steps)) {
            String label = String.isBlank((String) change.get('label')) ? 'Make this change' : (String) change.get('label');
            Map<String, Object> asked = askFirst(
                'change|' + JSON.serialize(steps), body.get('confirm'),
                'Kvell asks first: this saves ' + steps.size() + ' records (' + label + '). Go ahead?', stepLines(steps)
            );
            if (asked != null) return asked;
        }
        return KvellDoor.apply(JSON.serialize(change));
    }

    /** Why a change isn't one the connector offers, or null when it is. */
    private static String notAllowed(List<Object> steps) {
        for (Object raw : steps) {
            if (!(raw instanceof Map<String, Object>)) return 'Kvell couldn\'t read that change, so nothing was done.';
            Map<String, Object> step = (Map<String, Object>) raw;
            String op = String.valueOf(step.get('op'));
            String o = String.valueOf(step.get('o'));
            if (op == 'cover') continue;
            if (!ALLOWED.containsKey(op) || !ALLOWED.get(op).contains(o)) {
                return 'Kvell\'s connector doesn\'t make that kind of change. Make it on Kvell\'s own screen.';
            }
            Map<String, Object> fields = step.get('fields') instanceof Map<String, Object> ? (Map<String, Object>) step.get('fields') : new Map<String, Object>();
            if (o == 'Kvell_Message__c' && (fields.containsKey('Sent_At__c') || fields.containsKey('Sent_By__c')
                || (fields.containsKey('Status__c') && !DRAFT_STATUSES.contains(String.valueOf(fields.get('Status__c')))))) {
                return 'Only Send marks a ' + word('message', 'message') + ' sent. Nothing was saved.';
            }
        }
        return null;
    }

    /** Drafted messages alone: the screens save them after a change without asking (MSG-1). */
    private static Boolean draftsOnly(List<Object> steps) {
        for (Object raw : steps) {
            if (((Map<String, Object>) raw).get('o') != 'Kvell_Message__c') return false;
        }
        return true;
    }

    /** "6 absences recorded", "1 request changed": what a change saves, by kind, in the center's words. */
    private static List<String> stepLines(List<Object> steps) {
        Map<String, Integer> counts = new Map<String, Integer>();
        List<String> order = new List<String>();
        for (Object raw : steps) {
            Map<String, Object> step = (Map<String, Object>) raw;
            String op = String.valueOf(step.get('op'));
            String key = op == 'cover' ? 'cover|create' : NOUNS.get(String.valueOf(step.get('o'))) + '|' + op;
            if (!counts.containsKey(key)) {
                counts.put(key, 0);
                order.add(key);
            }
            counts.put(key, counts.get(key) + 1);
        }
        List<String> lines = new List<String>();
        for (String key : order) {
            String noun = key.substringBefore('|');
            String op = key.substringAfter('|');
            Integer n = counts.get(key);
            String verb = op == 'delete' ? 'removed' : op == 'update' ? 'changed' : noun == 'absence' ? 'recorded' : 'added';
            lines.add(n + ' ' + (n == 1 ? word(noun, noun) : plural(noun)) + ' ' + verb);
        }
        return lines;
    }

    private static final Map<String, String> NOUNS = new Map<String, String>{
        'Kvell_Absence__c' => 'absence', 'Kvell_Message__c' => 'message', 'Kvell_Request__c' => 'request', 'Kvell_Cover__c' => 'cover'
    };

    // ---------- sending ----------

    /**
     * Messages the admin reviewed, sent by the screens' own Apex (KvellController.sendMessages, MSG-12)
     * only after Kvell asked first and the same code came back (API-13): sent messages can't be taken back.
     */
    private static Map<String, Object> send(Map<String, Object> body) {
        List<Id> ids = new List<Id>();
        try {
            for (Object raw : body.get('ids') instanceof List<Object> ? (List<Object>) body.get('ids') : new List<Object>()) ids.add((Id) String.valueOf(raw));
        } catch (Exception e) {
            return refused('Kvell couldn\'t tell which ' + word('messages', 'messages') + ' to send, so nothing was sent.');
        }
        if (ids.isEmpty()) return refused('Choose a ' + word('message', 'message') + ' to send.');
        if (!Schema.SObjectType.Kvell_Message__c.isUpdateable()) return refused(NO_ACCESS);
        List<Kvell_Message__c> found = [
            SELECT Id, Status__c, Channel__c, Date__c, Teacher__r.Name, LastModifiedDate
            FROM Kvell_Message__c WHERE Id IN :ids WITH USER_MODE ORDER BY Date__c, Teacher__r.Name, Id
        ];
        if (found.size() != new Set<Id>(ids).size()) {
            return refused('Some of those ' + word('messages', 'messages') + ' aren\'t in Kvell any more, so nothing was sent. Read the ' + word('messages', 'messages') + ' to send again.');
        }
        List<String> lines = new List<String>();
        List<String> marks = new List<String>();
        for (Kvell_Message__c m : found) {
            String said = m.Teacher__r.Name + ', ' + longDate(m.Date__c);
            if (m.Status__c != 'Draft' && m.Status__c != 'Failed') {
                return refused('The ' + word('message', 'message') + ' to ' + said + ' was already sent or set aside, so nothing was sent.');
            }
            lines.add(said + (m.Channel__c == 'Copy' ? ', marked as sent (copied by you)' : ', by email'));
            marks.add(m.Id + ':' + m.Status__c + ':' + m.LastModifiedDate.getTime());
        }
        Integer n = found.size();
        String noun = n == 1 ? word('message', 'message') : word('messages', 'messages');
        Map<String, Object> asked = askFirst(
            'send|' + String.join(marks, ','), body.get('confirm'),
            'Kvell asks first: send ' + n + ' ' + noun + '? Sent ' + word('messages', 'messages') + ' can\'t be taken back.', lines
        );
        if (asked != null) return asked;
        List<Kvell_Message__c> sent = KvellController.sendMessages(ids, 'Sent ' + n + ' ' + noun);
        Map<Id, Kvell_Message__c> byId = new Map<Id, Kvell_Message__c>(found);
        List<Map<String, Object>> results = new List<Map<String, Object>>();
        for (Kvell_Message__c m : sent) {
            Kvell_Message__c was = byId.get(m.Id);
            results.add(new Map<String, Object>{
                'teacher' => was.Teacher__r.Name, 'date' => String.valueOf(was.Date__c), 'status' => m.Status__c, 'result' => m.Result__c
            });
        }
        return new Map<String, Object>{ 'ok' => true, 'results' => results };
    }

    // ---------- asking first ----------

    /**
     * Null when `given` is the code Kvell gave for exactly this (the same records, nothing changed
     * since: no newer history entry) within the last 5 minutes; otherwise what it would do and a new
     * code. A code is good once: what it allows writes a history entry, which changes the next code.
     */
    private static Map<String, Object> askFirst(String fingerprint, Object given, String question, List<String> lines) {
        Long minute = minuteInTest != null ? minuteInTest : Datetime.now().getTime() / 60000;
        // The code is keyed to the signed-in session, which the assistant never holds.
        String key = Test.isRunningTest() ? keyInTest : UserInfo.getSessionId();
        if (String.isBlank(key)) throw refusal('Kvell can\'t ask first over this connection, so nothing was done.');
        List<Kvell_Change__c> newest = [SELECT Id FROM Kvell_Change__c WITH USER_MODE ORDER BY CreatedDate DESC, Id DESC LIMIT 1];
        String seed = UserInfo.getUserId() + '|' + (newest.isEmpty() ? '' : String.valueOf(newest[0].Id)) + '|' + fingerprint;
        String typed = given == null ? '' : String.valueOf(given).toUpperCase().replaceAll('[^0-9A-Z]', '');
        if (String.isNotBlank(typed)) {
            for (Integer back = 0; back < CONFIRM_MINUTES; back++) {
                if (typed == codeFor(seed, minute - back, key)) return null;
            }
        }
        String said = String.isBlank(typed) ? question
            : 'That yes no longer matches: it is more than ' + CONFIRM_MINUTES + ' minutes old, or something changed since Kvell asked. Nothing was done. ' + question;
        return new Map<String, Object>{
            'ok' => false, 'kind' => 'ask', 'message' => said, 'would' => lines, 'confirm' => codeFor(seed, minute, key), 'minutes' => CONFIRM_MINUTES
        };
    }

    private static String codeFor(String seed, Long minute, String key) {
        String hex = EncodingUtil.convertToHex(Crypto.generateMac('hmacSHA256', Blob.valueOf(seed + '|' + minute), Blob.valueOf(key)));
        String code = '';
        for (Integer i = 0; i < 6; i++) {
            Integer value = hexValue(hex.substring(i * 2, i * 2 + 1)) * 16 + hexValue(hex.substring(i * 2 + 1, i * 2 + 2));
            Integer at = Math.mod(value, CODE_CHARACTERS.length());
            code += CODE_CHARACTERS.substring(at, at + 1);
        }
        return code;
    }

    private static Integer hexValue(String digit) {
        return '0123456789abcdef'.indexOf(digit);
    }

    // ---------- answers ----------

    private static void respond(Map<String, Object> answer) {
        RestResponse res = RestContext.response;
        // Always 200: an answer's kind says what happened, so the connector never reads Salesforce's own error page.
        res.statusCode = 200;
        res.addHeader('Content-Type', 'application/json');
        res.responseBody = Blob.valueOf(JSON.serialize(answer));
    }

    private static String resourceOf(RestRequest req) {
        String uri = req.requestURI == null ? '' : req.requestURI;
        return uri.substringAfterLast('/');
    }

    private static Map<String, Object> refused(String message) {
        return new Map<String, Object>{ 'ok' => false, 'kind' => 'refused', 'message' => message };
    }

    private static Boolean isAccess(Exception e) {
        return e instanceof SecurityException || (e instanceof QueryException && e.getMessage().containsIgnoreCase('access'))
            || e instanceof System.NoAccessException;
    }

    /**
     * A problem Kvell can't explain: kept for support under a six-character code, as the door keeps
     * its own (HIST-10), and said with the code at the end (API-16).
     */
    private static Map<String, Object> problem(String doing, Exception e, String what) {
        String code = '';
        for (Integer i = 0; i < 6; i++) {
            Integer at = Math.mod(Math.mod(Crypto.getRandomInteger(), CODE_CHARACTERS.length()) + CODE_CHARACTERS.length(), CODE_CHARACTERS.length());
            code += CODE_CHARACTERS.substring(at, at + 1) + (i == 2 ? '-' : '');
        }
        try {
            Datetime hourAgo = Datetime.now().addHours(-1);
            Id me = UserInfo.getUserId();
            if ([SELECT COUNT() FROM Kvell_Support_Log__c WHERE CreatedById = :me AND CreatedDate >= :hourAgo WITH USER_MODE] < LOGS_PER_HOUR) {
                insert as user new Kvell_Support_Log__c(
                    Code__c = code, Where__c = doing.abbreviate(255),
                    Detail__c = (e.getTypeName() + ': ' + e.getMessage() + '\n' + e.getStackTraceString()).abbreviate(32768)
                );
            }
        } catch (Exception logFailed) {
            System.debug(LoggingLevel.ERROR, 'Kvell support log not kept: ' + logFailed.getMessage());
        }
        return new Map<String, Object>{
            'ok' => false, 'kind' => 'problem', 'code' => code,
            'message' => what + ' Try again; if it happens again, tell whoever supports Kvell at your center. For support: ' + code + '.'
        };
    }

    private static AuraHandledException refusal(String message) {
        AuraHandledException e = new AuraHandledException(message);
        e.setMessage(message);
        return e;
    }

    // ---------- words ----------

    /** The center's word for a term (D48), read once a request. */
    private static String word(String key, String fallback) {
        if (centerWords == null) {
            centerWords = new Map<String, Object>();
            List<Kvell_Center__c> centers = [SELECT Words__c FROM Kvell_Center__c WITH USER_MODE ORDER BY Id LIMIT 1];
            try {
                if (!centers.isEmpty() && String.isNotBlank(centers[0].Words__c)) centerWords = (Map<String, Object>) JSON.deserializeUntyped(centers[0].Words__c);
            } catch (Exception e) {
                centerWords = new Map<String, Object>(); // unreadable words: Kvell's own
            }
        }
        Object custom = centerWords.get(key);
        return custom instanceof String && String.isNotBlank((String) custom) ? ((String) custom).trim() : fallback;
    }

    /** The center's plural: its own word when it has one, otherwise the word with an s. */
    private static String plural(String noun) {
        Object custom = word(noun + 's', null);
        return custom != null ? (String) custom : word(noun, noun) + 's';
    }

    /** "Tuesday, December 8". */
    private static String longDate(Date d) {
        return d == null ? 'no date' : Datetime.newInstanceGmt(d, Time.newInstance(12, 0, 0, 0)).formatGmt('EEEE, MMMM d');
    }
}
