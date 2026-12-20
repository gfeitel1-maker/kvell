/**
 * The teacher's time-off form (D65): a public page, no login, where a teacher asks for time off.
 * Security first (docs/SECURITY.md, docs/protocol/form.md):
 * - It runs as the site's guest user, with sharing. The guest may only create a Kvell Request
 *   (the Kvell Time Off Form permission set, ACCESS-28); its create and field access are checked
 *   before anything is saved (ACCESS-29).
 * - It reads nothing for the page and returns nothing it read: every answer is one of a few fixed
 *   outcomes, and a matched or unmatched email gets the same "sent" (FORM-5).
 * - Every field is checked here, whatever the page did (FORM-4). A filled hidden field or a form
 *   sent too fast is dropped silently (FORM-7, FORM-8); a limit per email and per day (FORM-9,
 *   FORM-10) bounds what spam can do.
 * - The page and its call are reached only by a location's private link (D241, FORM-25): its key, kept
 *   in the Kvell Form Link setting the guest can't read, is compared in constant time; without it the
 *   page answers as an address that isn't there, and send() as a form not turned on. Every answer asks
 *   search engines not to list it.
 * - Only the inner Guarded class steps outside the guest's access, for five narrow jobs: check the
 *   location the link's key names, find its
 *   one active teacher with this email (an Id, never shown), count today's form requests, say why the
 *   dates are refused (FORM-23: closed days, no-new-time-off days, notice; never who works there), and
 *   save the checked request with its teacher (the guest can't see the teacher it links to).
 */
public with sharing class KvellTimeOffForm {
    @TestVisible private static final Integer MAX_EMAIL = 254;
    @TestVisible private static final Integer MAX_NOTE = 1000;
    @TestVisible private static final Integer MIN_FILL_MS = 3000;
    @TestVisible private static final Integer PER_EMAIL_PER_DAY = 3;
    @TestVisible private static final Integer PER_CENTER_PER_DAY = 50;
    @TestVisible private static final Integer DAYS_BACK = 7;
    @TestVisible private static final Integer DAYS_AHEAD = 366;
    @TestVisible private static final Integer MAX_SPAN_DAYS = 60;

    private static final Map<String, String> KINDS = new Map<String, String>{
        'sick' => 'Sick', 'vacation' => 'Vacation', 'other' => 'Other'
    };
    private static final Pattern ADDRESS_SHAPE = Pattern.compile('^[^\\s@<>()\\[\\],;:"\\\\]+@[^\\s@<>()\\[\\],;:"\\\\]+\\.[A-Za-z]{2,}$');
    private static final Pattern CLOCK = Pattern.compile('^([01][0-9]|2[0-3]):([0-5][0-9])(:00(\\.000)?)?$');
    private static final Pattern ISO_DAY = Pattern.compile('^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
    // Control characters other than tab and line breaks, which a note never needs.
    private static final Pattern CONTROL = Pattern.compile('[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]');

    /** FORM-25 (D241): the shortest a link's key may be, and its shape; any other key opens nothing. */
    @TestVisible private static final Integer KEY_MIN = 32;
    /** FORM-25: what the support log says when two locations share a form key, and how often at most. */
    @TestVisible private static final String SHARED_WHERE = 'Teacher form link';
    @TestVisible private static final String SHARED_KEY = 'Two locations share this form key, so it opens neither. Give each location its own key in Setup, Custom Settings, Kvell Form Link.';
    private static final Integer SHARED_LOGS_PER_HOUR = 5;
    private static final Pattern KEY_SHAPE = Pattern.compile('^[A-Za-z0-9_-]+$');

    /** FORM-23 (R47): what the form says after a refusal, unless the center has its own words. */
    @TestVisible private static final String OFFICE = 'Please contact the office.';
    /** For tests: the time to count notice from, in place of now. */
    @TestVisible private static Datetime nowForTest;

    /** What the page is told: an outcome, and for "check" the fields to fix in plain words. */

    public class Answer {
        @AuraEnabled public String outcome;
        @AuraEnabled public Map<String, String> errors = new Map<String, String>();
        /** FORM-23: the refusal's words, for outcome "refused". */
        @AuraEnabled public String message;
        Answer(String outcome) {
            this.outcome = outcome;
        }
    }

    /**
     * Sends one request. outcome is "sent" (also for a dropped bot, so a bot learns nothing),
     * "check" (fix the fields in errors), "tooMany" (this email's limit today), "full" (the
     * location's limit today), "closed" (the form isn't turned on for this site, or the link's key is
     * no location's: the same answer, so it never says which there are, FORM-22, FORM-25) or
     * "refused" (FORM-23, R47: a fact about the dates, said in message; nothing about who works there).
     * `location` is the link's key (FORM-25): the page passes it under the name it always had.
     */
    @AuraEnabled(cacheable=false)
    public static Answer send(String email, String kind, String firstDay, String lastDay, Boolean wholeDay,
            String startTime, String endTime, String note, String extra, Integer elapsedMs, String location) {
        // FORM-7, FORM-8: a bot filled the hidden field or sent faster than a person can. Said to be
        // sent, saved nowhere.
        if (String.isNotEmpty(extra) || elapsedMs == null || elapsedMs < MIN_FILL_MS) return new Answer('sent');

        Answer check = new Answer('check');
        String address = email == null ? '' : email.trim().toLowerCase();
        if (address == '') check.errors.put('email', 'Enter your email address.');
        else if (address.length() > MAX_EMAIL || !ADDRESS_SHAPE.matcher(address).matches()) {
            check.errors.put('email', 'Enter an email address like name@example.org.');
        }

        String kindValue = kind == null ? null : KINDS.get(kind.trim().toLowerCase());
        if (kindValue == null) check.errors.put('kind', 'Choose sick, vacation or other.');

        Date today = Date.today();
        Date first = toDay(firstDay);
        Date last = String.isBlank(lastDay) ? null : toDay(lastDay);
        if (first == null) check.errors.put('firstDay', 'Enter the first day off.');
        else if (first < today.addDays(-DAYS_BACK) || first > today.addDays(DAYS_AHEAD)) {
            check.errors.put('firstDay', 'Enter a first day from a week ago to a year from now.');
        }
        if (String.isNotBlank(lastDay) && last == null) check.errors.put('lastDay', 'Enter the last day as a date, or leave it empty.');
        else if (last != null && first != null && last < first) check.errors.put('lastDay', 'The last day can\'t be before the first day.');
        else if (last != null && first != null && first.daysBetween(last) > MAX_SPAN_DAYS) {
            check.errors.put('lastDay', 'Ask for up to ' + MAX_SPAN_DAYS + ' days at a time.');
        }

        Time startAt = null;
        Time endAt = null;
        if (wholeDay != true) {
            startAt = toTime(startTime);
            endAt = toTime(endTime);
            if (startAt == null || endAt == null) check.errors.put('times', 'Enter both times, on a 5-minute mark, or choose whole day.');
            else if (endAt <= startAt) check.errors.put('times', 'The end time must be after the start time.');
        }

        String text = note == null ? '' : CONTROL.matcher(note).replaceAll('').trim();
        if (text.length() > MAX_NOTE) check.errors.put('note', 'Use ' + MAX_NOTE + ' characters or fewer.');
        if (!check.errors.isEmpty()) return check;

        Guarded guarded = new Guarded();
        Id here = guarded.location(location);
        if (here == null) return new Answer('closed');

        Kvell_Request__c request = new Kvell_Request__c(
            Source__c = 'Form', Status__c = 'New', From__c = address, Kind__c = kindValue,
            Start_Date__c = first, End_Date__c = last, Start_Time__c = startAt, End_Time__c = endAt,
            Text__c = text == '' ? null : text
        );
        // ACCESS-29: the guest must be allowed to create the request and every field the form fills,
        // or nothing is saved (the form isn't turned on).
        try {
            if (!Security.stripInaccessible(AccessType.CREATABLE, new List<Kvell_Request__c>{ request }).getRemovedFields().isEmpty()) {
                return new Answer('closed');
            }
        } catch (NoAccessException e) {
            return new Answer('closed');
        }
        // FORM-23 (R47): refused only on facts about the dates, and only once the form is turned on (above), so a
        // site not set up says nothing of the center. Saved nowhere, so no limit counts it.
        String refusal = guarded.refusal(here, kindValue == 'Sick', first, last == null ? first : last, startAt);
        if (refusal != null) {
            Answer refused = new Answer('refused');
            refused.message = refusal;
            return refused;
        }
        if (guarded.formRequestsToday(here, null) >= PER_CENTER_PER_DAY) return new Answer('full');
        if (guarded.formRequestsToday(here, address) >= PER_EMAIL_PER_DAY) return new Answer('tooMany');
        request.Center__c = here;
        // FORM-6: linked only to the location's one active teacher with this address; otherwise saved unmatched.
        request.Teacher__c = guarded.activeTeacher(here, address);
        guarded.save(request);
        return new Answer('sent');
    }

    /** FORM-25: whether the page's link holds a location's key; without one the page shows nothing at all. */
    public Boolean known { get; private set; }

    /**
     * FORM-25 (D241): the page's action, as the site's guest. Every answer asks search engines not to list
     * it and sends no referrer (the key is in the address). A link without a location's key is answered in
     * place, with no redirect, by a page with nothing on it, as close to an address the site doesn't have
     * as Visualforce allows. send() checks the key again: the page is never the only gate.
     */
    public PageReference open() {
        PageReference page = ApexPages.currentPage();
        page.getHeaders().put('X-Robots-Tag', 'noindex, nofollow');
        page.getHeaders().put('Referrer-Policy', 'no-referrer');
        known = new Guarded().byKey(page.getParameters().get('key')) != null;
        return null;
    }

    /** FORM-25: a text's SHA-256, in hex, so two keys are compared at one length whatever theirs. */
    private static String digest(String text) {
        return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(text)));
    }

    /** FORM-25: two digests compared in constant time: every character, never stopping at the first that differs. */
    @TestVisible
    private static Boolean same(String a, String b) {
        Integer differ = a.length() ^ b.length();
        Integer shorter = Math.min(a.length(), b.length());
        for (Integer i = 0; i < shorter; i++) differ = differ | (a.charAt(i) ^ b.charAt(i));
        return differ == 0;
    }

    /** FORM-25: a key of the shape a link's key must have. */
    private static Boolean keyShaped(String key) {
        return key != null && key.length() >= KEY_MIN && key.length() <= 255 && KEY_SHAPE.matcher(key).matches();
    }

    /** R34: the weekdays the center opens, 1 (Monday) to 7; Monday to Friday when it sets none. */
    @TestVisible
    private static Set<Integer> openWeekdays(String picked) {
        List<String> names = new List<String>{ 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday' };
        Set<Integer> open = new Set<Integer>();
        if (String.isBlank(picked)) return new Set<Integer>{ 1, 2, 3, 4, 5 };
        for (String name : picked.split(';')) {
            Integer at = names.indexOf(name.trim());
            if (at >= 0) open.add(at + 1);
        }
        return open;
    }

    /** A date's weekday, 1 (Monday) to 7, whatever the user's language. */
    @TestVisible
    private static Integer weekday(Date day) {
        // 1900-01-01 was a Monday.
        return Math.mod(Date.newInstance(1900, 1, 1).daysBetween(day), 7) + 1;
    }

    /** R23: a special day falls on a date: its own, or a weekly repeat up to its last day, but not a day taken off it. */
    @TestVisible
    private static Boolean occurs(Kvell_Special_Day__c d, Date day) {
        String text = String.valueOf(day);
        if (String.isNotBlank(d.Skipped_Dates__c)) {
            for (String skipped : d.Skipped_Dates__c.split('[,;\\s]+')) {
                if (skipped == text) return false;
            }
        }
        if (d.Date__c == day) return true;
        return d.Repeat_Until__c != null && day > d.Date__c && day <= d.Repeat_Until__c && Math.mod(d.Date__c.daysBetween(day), 7) == 0;
    }

    /** A date written yyyy-mm-dd, or null if it isn't a real one. */
    @TestVisible
    private static Date toDay(String value) {
        if (value == null || !ISO_DAY.matcher(value.trim()).matches()) return null;
        List<String> parts = value.trim().split('-');
        Integer y = Integer.valueOf(parts[0]);
        Integer m = Integer.valueOf(parts[1]);
        Integer d = Integer.valueOf(parts[2]);
        if (m < 1 || m > 12 || d < 1 || d > Date.daysInMonth(y, m)) return null;
        return Date.newInstance(y, m, d);
    }

    /** A time written hh:mm on a 5-minute mark (R11), or null. */
    @TestVisible
    private static Time toTime(String value) {
        Matcher m = value == null ? null : CLOCK.matcher(value.trim());
        if (m == null || !m.matches()) return null;
        Integer minute = Integer.valueOf(m.group(2));
        if (Math.mod(minute, 5) != 0) return null;
        return Time.newInstance(Integer.valueOf(m.group(1)), minute, 0, 0);
    }

    /**
     * The only code that steps outside the guest's access (ACCESS-29). Each method returns a count
     * or an Id that never leaves this class's caller, so nothing read reaches the page; the one
     * exception is a refusal's words (FORM-23), which say only what the center wrote for it.
     */
    private without sharing class Guarded {
        /**
         * FORM-22, FORM-25: the location whose link's key this is, or null (no key, a wrong one, or a location
         * that isn't there). FORM-24: null too when that location turned the form off, so the form answers as
         * one not turned on.
         */
        Id location(String key) {
            Id wanted = byKey(key);
            if (wanted == null) return null;
            List<Kvell_Center__c> found = [SELECT Id, Form_Off__c FROM Kvell_Center__c WHERE Id = :wanted WITH SYSTEM_MODE];
            return found.isEmpty() || found[0].Form_Off__c == true ? null : found[0].Id;
        }

        /**
         * FORM-25 (D241): the location the Kvell Form Link setting gives this key, or null. Every entry is
         * compared, by digest and in constant time; a key two locations share opens neither, and the
         * support log says so (sharedKey).
         */
        Id byKey(String key) {
            if (!keyShaped(key)) return null;
            String given = digest(key);
            Set<Id> matched = new Set<Id>();
            for (Kvell_Form_Link__c link : Kvell_Form_Link__c.getAll().values()) {
                Boolean match = same(given, digest(link.Key__c == null ? '' : link.Key__c));
                if (match && keyShaped(link.Key__c)) matched.add(KvellLocations.idOf(link.Location__c == null ? '' : link.Location__c.trim()));
            }
            matched.remove(null);
            if (matched.size() > 1) sharedKey();
            return matched.size() == 1 ? new List<Id>(matched)[0] : null;
        }

        /**
         * FORM-25: one line in the support log that two locations share a form key, holding no key, location
         * or anything sent; at most SHARED_LOGS_PER_HOUR, so a flood of visits can't fill the log. The guest
         * can't write the log itself, so it is written here, in system mode.
         */
        void sharedKey() {
            Datetime hourAgo = Datetime.now().addHours(-1);
            Integer lately = [SELECT COUNT() FROM Kvell_Support_Log__c WHERE Where__c = :SHARED_WHERE AND CreatedDate >= :hourAgo WITH SYSTEM_MODE];
            if (lately >= SHARED_LOGS_PER_HOUR) return;
            String code = '';
            String chars = KvellAnswers.CODE_CHARACTERS;
            for (Integer i = 0; i < 6; i++) {
                Integer at = Math.mod(Math.mod(Crypto.getRandomInteger(), chars.length()) + chars.length(), chars.length());
                code += chars.substring(at, at + 1) + (i == 2 ? '-' : '');
            }
            try {
                Database.insert(new Kvell_Support_Log__c(Code__c = code, Where__c = SHARED_WHERE, Detail__c = SHARED_KEY), AccessLevel.SYSTEM_MODE);
            } catch (Exception e) {
                System.debug(LoggingLevel.ERROR, 'Kvell support log not kept: ' + e.getTypeName()); // the form answers the same
            }
        }

        /** The location's form requests today, from this address, or from anyone when address is null. */
        Integer formRequestsToday(Id here, String address) {
            if (address == null) {
                return [SELECT COUNT() FROM Kvell_Request__c WHERE Center__c = :here AND Source__c = 'Form' AND CreatedDate = TODAY WITH SYSTEM_MODE];
            }
            return [SELECT COUNT() FROM Kvell_Request__c WHERE Center__c = :here AND Source__c = 'Form' AND From__c = :address AND CreatedDate = TODAY WITH SYSTEM_MODE];
        }

        /** The location's one active teacher with this address, or null when none or more than one has it. */
        Id activeTeacher(Id here, String address) {
            List<Kvell_Teacher__c> found = [
                SELECT Id FROM Kvell_Teacher__c WHERE Center__c = :here AND Email__c = :address AND Active__c = true
                    AND (Inactive_From__c = null OR Inactive_From__c > TODAY) WITH SYSTEM_MODE LIMIT 2
            ];
            return found.size() == 1 ? found[0].Id : null;
        }

        /**
         * FORM-23, R47 (D197, D204): why the form turns a request away, in the words it says, or null. In the
         * rules' order: every day closed; a no-new-time-off day among its open days, unless sick time;
         * less notice than the center needs, counted on the center's clock to the start of its first open
         * day (its start time, else the center's opening, else midnight), unless sick time.
         */
        String refusal(Id here, Boolean sick, Date first, Date last, Time startAt) {
            Kvell_Center__c center = [
                SELECT Open_Weekdays__c, Open_Time__c, Notice_Needed__c, Form_Words__c, Time_Zone__c
                FROM Kvell_Center__c WHERE Id = :here WITH SYSTEM_MODE
            ];
            List<Kvell_Special_Day__c> days = [
                SELECT Id, Date__c, Closed__c, No_New_Time_Off__c, Repeat_Until__c, Skipped_Dates__c, (SELECT Id FROM Rooms__r)
                FROM Kvell_Special_Day__c
                WHERE Center__c = :here AND (Closed__c = true OR No_New_Time_Off__c = true) AND Date__c <= :last
                    AND (Date__c >= :first OR Repeat_Until__c >= :first)
                WITH SYSTEM_MODE
            ];
            Set<Integer> open = openWeekdays(center.Open_Weekdays__c);
            List<Date> openDays = new List<Date>();
            Boolean noNew = false;
            for (Date day = first; day <= last; day = day.addDays(1)) {
                Boolean closed = !open.contains(weekday(day));
                Boolean marked = false;
                for (Kvell_Special_Day__c d : days) {
                    if (!occurs(d, day)) continue;
                    if (d.Closed__c && d.Rooms__r.isEmpty()) closed = true;
                    if (d.No_New_Time_Off__c) marked = true;
                }
                if (closed) continue;
                openDays.add(day);
                if (marked) noNew = true;
            }
            if (openDays.isEmpty()) return 'We\'re closed that day.';
            String words = String.isBlank(center.Form_Words__c) ? OFFICE : center.Form_Words__c.trim();
            if (noNew && !sick) return 'We\'re not taking new time-off requests for that day. ' + words;
            Decimal needs = center.Notice_Needed__c;
            if (!sick && needs != null && needs >= 1 && needs == needs.intValue()) {
                String zone = String.isBlank(center.Time_Zone__c) ? 'UTC' : center.Time_Zone__c;
                Datetime now = nowForTest != null ? nowForTest : Datetime.now();
                Date sentDay = Date.valueOf(now.format('yyyy-MM-dd', zone));
                Integer sentAt = Integer.valueOf(now.format('H', zone)) * 60 + Integer.valueOf(now.format('m', zone));
                Time starts = startAt != null ? startAt : center.Open_Time__c;
                Integer startMinute = starts == null ? 0 : starts.hour() * 60 + starts.minute();
                Integer minutes = sentDay.daysBetween(openDays[0]) * 1440 + startMinute - sentAt;
                if (minutes < needs.intValue() * 60) return 'That\'s less notice than we need. ' + words;
            }
            return null;
        }

        /** Saves the checked request, linking a teacher the guest itself can't see. */
        void save(Kvell_Request__c request) {
            Database.insert(request, AccessLevel.SYSTEM_MODE);
        }
    }
}
