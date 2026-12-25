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
    // As support codes: characters that can't be mistaken for one another.
    private static final String CODE_CHARACTERS = KvellAnswers.CODE_CHARACTERS;

    /** What the connector may change, and how: everything else is refused (API-9). */
    private static final Map<String, Set<String>> ALLOWED = new Map<String, Set<String>>{
        'create' => new Set<String>{ 'Kvell_Absence__c', 'Kvell_Message__c' },
        'update' => new Set<String>{ 'Kvell_Request__c', 'Kvell_Message__c' },
        'delete' => new Set<String>{ 'Kvell_Cover__c' }
    };
    private static final Set<String> DRAFT_STATUSES = new Set<String>{ 'Draft', 'Discarded' };

    @TestVisible
    private static Boolean failInTest = false; // lets a test meet a problem Kvell can't explain
    @TestVisible
    private static Long minuteInTest = null; // lets a test move the clock on past a yes's 5 minutes
    @TestVisible
    private static String keyInTest = 'test'; // a test's stand-in for the signed-in session

    // ---------- the two doors ----------

    /** Reads: /kvell/v1/center?from=&to=&location= and /kvell/v1/history?day=&area=&location=&since=. */
    @HttpGet
    global static void read() {
        respond(handleGet(RestContext.request));
    }

    /** Changes: { action: 'change', location?, change, confirm? }, { action: 'send', location?, ids, confirm? } or { action: 'taken', location?, taken, seen }. */
    @HttpPost
    global static void act() {
        respond(handlePost(RestContext.request));
    }

    @TestVisible
    private static Map<String, Object> handleGet(RestRequest req) {
        String what = resourceOf(req);
        try {
            if (Test.isRunningTest() && failInTest) throw new NullPointerException();
            if (what == 'center') return center(req.params.get('from'), req.params.get('to'), req.params.get('location'));
            if (what == 'history') return history(req.params.get('day'), req.params.get('area'), req.params.get('location'), req.params.get('since'));
            return refused('Kvell\'s connector has nothing called "' + what + '" to read.');
        } catch (AuraHandledException e) {
            return refused(e.getMessage());
        } catch (Exception e) {
            if (KvellAnswers.isAccess(e)) return refused(KvellAnswers.NO_ACCESS);
            return problem('Reading ' + what, e, 'Something went wrong, and nothing was changed.');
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
            if (action == 'taken') return taken(body);
            return refused('Kvell\'s connector can\'t do "' + action + '".');
        } catch (AuraHandledException e) {
            return refused(e.getMessage());
        } catch (Exception e) {
            if (KvellAnswers.isAccess(e)) return refused(KvellAnswers.NO_ACCESS);
            return problem('Connector: ' + action, e, 'Something went wrong, and nothing was done.');
        }
    }

    // ---------- which location ----------

    /**
     * API-26 (D119): the location named, by its name as Kvell has it (letter case and spaces aside) or
     * its Id; none named is fine when there is only one. With several and none named, or a name that
     * matches none or more than one, it is refused in words that list them: never guessed.
     */
    private static Id locationOf(Object given) {
        KvellAnswers.at(null);
        List<Kvell_Center__c> all = KvellLocations.all();
        String asked = given == null ? '' : String.valueOf(given).normalizeSpace();
        List<String> names = new List<String>();
        List<Kvell_Center__c> found = new List<Kvell_Center__c>();
        for (Kvell_Center__c c : all) {
            names.add(c.Name);
            if (c.Name.normalizeSpace().equalsIgnoreCase(asked)) found.add(c);
        }
        Kvell_Center__c exact = KvellLocations.named(all, asked);
        Kvell_Center__c one = exact != null ? exact : String.isBlank(asked) ? KvellLocations.only(all) : found.size() == 1 ? found[0] : null;
        if (KvellLocations.noneToOpen(all)) throw refusal(KvellLocations.NONE_TO_OPEN + ' Nothing was done.'); // ACCESS-47
        if (one == null && (String.isNotBlank(asked) || !all.isEmpty())) {
            String noun = word('location', 'location');
            String nouns = plural('location');
            String which = 'The ' + nouns + ' are: ' + String.join(names, ', ') + '. Nothing was done.';
            if (String.isBlank(asked)) throw refusal('Which ' + noun + '? ' + which);
            if (found.size() > 1) throw refusal('More than one ' + noun + ' is called "' + asked + '". Please rename one in Kvell first. Nothing was done.');
            throw refusal('No ' + noun + ' is called "' + asked + '" in Kvell. ' + (all.isEmpty() ? 'There are none yet. Nothing was done.' : which));
        }
        KvellAnswers.at(one?.Id);
        return one?.Id;
    }

    // ---------- reads ----------

    /**
     * The screens' own read (KvellController.loadCenter, user mode), which reads Salesforce's time
     * first and answers it with the records (HIST-3), so a change made from it carries when it was read. An absence's
     * reason and a request's own words never leave Salesforce this way (API-6, D25). With them, each only when there is any: when
     * someone can't be there because of another job (`notHere`), and what working out their times there again needs (`redo`, API-502).
     */
    private static Map<String, Object> center(String fromText, String toText, String location) {
        Date fromDate = dateOf(fromText);
        Date toDate = dateOf(toText);
        Map<String, Object> loaded = KvellController.loadCenter(fromDate, toDate, locationOf(location), null);
        Map<String, List<SObject>> records = (Map<String, List<SObject>>) loaded.get('records');
        for (SObject a : records.get('absences')) a.put('Reason__c', null);
        for (SObject r : records.get('requests')) r.put('Text__c', null);
        Map<String, Object> answer = new Map<String, Object>{ 'ok' => true, 'now' => loaded.get('now'), 'me' => loaded.get('me'), 'location' => loaded.get('location'), 'records' => records };
        for (String key : new List<String>{ 'notHere', 'redo' }) if (loaded.get(key) != null) answer.put(key, loaded.get(key));
        return answer;
    }

    /** One day's history; with `since`, also `told`: when what the location is told of someone's other job changed after that, if it did (DATA-79). */
    private static Map<String, Object> history(String day, String area, String location, String since) {
        Id here = locationOf(location);
        Map<String, Object> found = KvellController.loadHistory(day, area, here);
        found.put('ok', true);
        Object told = String.isBlank(since) ? null : KvellController.changesSince(since, here).get('told');
        if (told != null) found.put('told', told);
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
        if (change.get('undo') != null) return refused('Please use Undo in Kvell itself.');
        // API-501: the warning and the typed name are on Kvell's screen only.
        if (change.containsKey('erase')) return refused('Please erase a person\'s details in Kvell itself. Nothing was erased.');
        if (change.containsKey('taken')) return refused('Please make that change in Kvell itself.'); // it has an action of its own
        List<Object> steps = change.get('steps') instanceof List<Object> ? (List<Object>) change.get('steps') : new List<Object>();
        Id here = locationOf(body.get('location') != null ? body.get('location') : change.get('location'));
        change.put('location', here);
        String notAllowed = notAllowed(steps);
        if (notAllowed != null) return refused(notAllowed);
        if (steps.size() > MANY && !draftsOnly(steps)) {
            String label = String.isBlank((String) change.get('label')) ? 'Make this change' : (String) change.get('label');
            Map<String, Object> asked = askFirst(here,
                'change|' + JSON.serialize(steps), body.get('confirm'),
                'This saves ' + steps.size() + ' records (' + label + '). Go ahead?', stepLines(steps)
            );
            if (asked != null) return asked;
        }
        return KvellDoor.apply(JSON.serialize(change));
    }

    /** API-502: when a job takes someone, worked out again after a change by the screens' own rules, for the door to check and keep (DATA-76). */
    private static Map<String, Object> taken(Map<String, Object> body) {
        Object taken = body.get('taken') == null ? new List<Object>() : body.get('taken');
        return KvellDoor.apply(JSON.serialize(new Map<String, Object>{ 'taken' => taken, 'seen' => body.get('seen'), 'location' => locationOf(body.get('location')) }));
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
                return 'Please make that change in Kvell itself.';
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
        if (!Schema.SObjectType.Kvell_Message__c.isUpdateable()) return refused(KvellAnswers.NO_ACCESS);
        Id here = locationOf(body.get('location'));
        List<Kvell_Message__c> found = [
            SELECT Id, Status__c, Channel__c, Date__c, Teacher__r.Name, LastModifiedDate
            FROM Kvell_Message__c WHERE Id IN :ids AND Teacher__r.Center__c = :here WITH USER_MODE ORDER BY Date__c, Teacher__r.Name, Id
        ];
        if (found.size() != new Set<Id>(ids).size()) {
            return refused('Nothing was sent: some of those ' + word('messages', 'messages') + ' are no longer available. Please read the list again.');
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
        Map<String, Object> asked = askFirst(here,
            'send|' + String.join(marks, ','), body.get('confirm'),
            'Send ' + n + ' ' + noun + '? This can\'t be undone.', lines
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
    private static Map<String, Object> askFirst(Id here, String fingerprint, Object given, String question, List<String> lines) {
        Long minute = minuteInTest != null ? minuteInTest : Datetime.now().getTime() / 60000;
        // The code is keyed to the signed-in session, which the assistant never holds.
        String key = Test.isRunningTest() ? keyInTest : UserInfo.getSessionId();
        if (String.isBlank(key)) throw refusal('Kvell can\'t ask first over this connection, so nothing was done.');
        List<Kvell_Change__c> newest = [SELECT Id FROM Kvell_Change__c WHERE Center__c = :here WITH USER_MODE ORDER BY CreatedDate DESC, Id DESC LIMIT 1];
        String seed = UserInfo.getUserId() + '|' + (newest.isEmpty() ? '' : String.valueOf(newest[0].Id)) + '|' + fingerprint;
        String typed = given == null ? '' : String.valueOf(given).toUpperCase().replaceAll('[^0-9A-Z]', '');
        if (String.isNotBlank(typed)) {
            for (Integer back = 0; back < CONFIRM_MINUTES; back++) {
                if (sameCode(typed, codeFor(seed, minute - back, key))) return null;
            }
        }
        String said = String.isBlank(typed) ? question
            : 'Nothing was done: something changed, or more than ' + CONFIRM_MINUTES + ' minutes passed. ' + question;
        return new Map<String, Object>{
            'ok' => false, 'kind' => 'ask', 'message' => said, 'would' => lines, 'confirm' => codeFor(seed, minute, key), 'minutes' => CONFIRM_MINUTES
        };
    }

    /**
     * API-14: whether a typed code is the one Kvell made, compared in constant time: both are hashed
     * first, so neither the length typed nor where the two first differ shows in the time taken.
     */
    @TestVisible
    private static Boolean sameCode(String typed, String made) {
        String a = EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(typed == null ? '' : typed)));
        String b = EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(made == null ? '' : made)));
        Integer differ = 0;
        for (Integer i = 0; i < a.length(); i++) differ |= a.charAt(i) ^ b.charAt(i);
        return differ == 0;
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

    // Kvell's answers are KvellAnswers' (HIST-10, API-16): access, refusals, support codes and the center's words.

    private static Map<String, Object> refused(String message) {
        return KvellAnswers.refused(message);
    }

    private static Map<String, Object> problem(String doing, Exception e, String what) {
        return KvellAnswers.problem(doing, e, what);
    }

    private static AuraHandledException refusal(String message) {
        return KvellAnswers.refusal(message);
    }

    // ---------- words ----------

    /** The center's word for a term (D48). */
    private static String word(String key, String fallback) {
        return KvellAnswers.word(key, fallback);
    }

    /** The center's plural: its own word when it has one, otherwise the word with an s. */
    private static String plural(String noun) {
        Object custom = word(noun + 's', null);
        return custom != null ? (String) custom : word(noun, noun) + 's';
    }

    /** "Tue, Dec 8", written short (D161). */
    private static String longDate(Date d) {
        return d == null ? 'no date' : Datetime.newInstanceGmt(d, Time.newInstance(12, 0, 0, 0)).formatGmt('EEE, MMM d');
    }
}
