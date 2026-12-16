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
 * - Only the inner Guarded class steps outside the guest's access, for four narrow jobs: check the
 *   location the link names, find its
 *   one active teacher with this email (an Id, never shown), count today's form requests, and save
 *   the checked request with its teacher (the guest can't see the teacher it links to).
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

    /** What the page is told: an outcome, and for "check" the fields to fix in plain words. */
    public class Answer {
        @AuraEnabled public String outcome;
        @AuraEnabled public Map<String, String> errors = new Map<String, String>();
        Answer(String outcome) {
            this.outcome = outcome;
        }
    }

    /**
     * Sends one request. outcome is "sent" (also for a dropped bot, so a bot learns nothing),
     * "check" (fix the fields in errors), "tooMany" (this email's limit today), "full" (the
     * location's limit today) or "closed" (the form isn't turned on for this site, or the link names
     * a location that isn't there: the same answer, so it never says which there are, FORM-22).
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
        else if (address.codePointCount(0, address.length()) > MAX_EMAIL || !ADDRESS_SHAPE.matcher(address).matches()) {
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
        // SHOW-178: counted as the page counts, and as Salesforce's fields do: an emoji is one character (length() counts two).
        if (text.codePointCount(0, text.length()) > MAX_NOTE) check.errors.put('note', 'Keep the note to ' + MAX_NOTE + ' characters.');
        if (!check.errors.isEmpty()) return check;

        Guarded guarded = new Guarded();
        Id here = guarded.location(location);
        if (here == null) return new Answer('closed');
        if (guarded.formRequestsToday(here, null) >= PER_CENTER_PER_DAY) return new Answer('full');
        if (guarded.formRequestsToday(here, address) >= PER_EMAIL_PER_DAY) return new Answer('tooMany');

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
        request.Center__c = here;
        // FORM-6: linked only to the location's one active teacher with this address; otherwise saved unmatched.
        request.Teacher__c = guarded.activeTeacher(here, address);
        guarded.save(request);
        return new Answer('sent');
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
     * or an Id that never leaves this class's caller, so nothing read reaches the page.
     */
    private without sharing class Guarded {
        /** FORM-22: the location the link names, or null; with none named, the first there was, so links given out before others were added still work. */
        Id location(String named) {
            if (String.isBlank(named)) {
                List<Kvell_Center__c> first = [SELECT Id FROM Kvell_Center__c WITH SYSTEM_MODE ORDER BY CreatedDate, Id LIMIT 1];
                return first.isEmpty() ? null : first[0].Id;
            }
            Id wanted = KvellLocations.idOf(named.trim());
            List<Kvell_Center__c> found = [SELECT Id FROM Kvell_Center__c WHERE Id = :wanted WITH SYSTEM_MODE];
            return found.isEmpty() ? null : found[0].Id;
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

        /** Saves the checked request, linking a teacher the guest itself can't see. */
        void save(Kvell_Request__c request) {
            Database.insert(request, AccessLevel.SYSTEM_MODE);
        }
    }
}
