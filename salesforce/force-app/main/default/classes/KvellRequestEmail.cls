/**
 * Kvell's email address (D65): an admin forwards a teacher's email to it, and it becomes a new
 * time-off request on the Time off screen. Only mail from an active Salesforce user who holds Kvell
 * Admin is taken (ACCESS-25); anyone else's is flagged as suspicious in the support log, unanswered
 * (ACCESS-51); an admin's too large or without text is refused in a reply in
 * plain words and nothing is saved (LEAVE-51). Attachments are never kept (ACCESS-26).
 *
 * Nothing is guessed here (D66): the request keeps the email's subject and text, with the forwarded
 * lines ("From:", "Date:") as they came, and the Time off screen reads the teacher, days and times
 * from that text when it is shown, marked unchecked, as it does for pasted text (LEAVE-50).
 *
 * Each location has its own secret address (D242, ACCESS-50): one of the service's addresses, a short part
 * the center chooses before the @ and a long random part Salesforce generates after it, typed in that
 * location's Setup (Kvell_Email__c). The address the mail
 * was delivered to (its envelope's To) names the one location it may act on, and a request belongs there
 * (D126) only when the admin forwarding it can open that location, whatever the user this runs as can
 * (LEAVE-76). Mail to an address no location has, or that two locations share, is dropped unanswered,
 * with a line in the support log that holds nothing of the message. Who sent it is proven by the
 * service's sender authentication (ACCESS-49) and then checked as an admin (ACCESS-25); the envelope's
 * sender is not compared, since forwarding (SRS) and mail gateways rewrite it.
 *
 * A center may also take requests from its teachers' own addresses (LEAVE-82, D199, Teachers_Email__c):
 * then mail from anyone who isn't an admin is taken only from an address that matches exactly one active
 * teacher, someone with several jobs being one (DATA-69), at a location that takes teachers' mail, at most PER_TEACHER_PER_DAY a day; anything else is
 * dropped. Every such sender gets the same short reply, saved or not, so the reply never tells who works
 * there; it comes only from the center's shared address (an organization-wide email address named "Kvell"),
 * and with none, no reply is sent. Mail whose sending server can't be proven never reaches this class (the service's
 * authentication, ACCESS-49).
 *
 * The email service runs as the user its address names ("Context User" in Setup); the request is
 * saved as that user (user mode, ACCESS-5), so that user must hold Kvell Admin and be able to open
 * every location (Kvell Overseer). In a center moved over to People and access (none is yet) that user may
 * open nothing: the access question has answered for the forwarder, or the address for the teacher, and both
 * kinds of mail are saved in system mode (docs/engineering/access-salesforce.md, "What must ask").
 */
public with sharing class KvellRequestEmail implements Messaging.InboundEmailHandler {
    /** The most text a request keeps, as Add request allows (LEAVE-13). */
    @TestVisible
    private static final Integer MAX_TEXT = 32000;

    @TestVisible
    private static final String NO_TEXT = 'This request wasn\'t saved because the email had no text. '
        + 'Please forward it with the message in the body.';
    @TestVisible
    private static final String TOO_LARGE = 'This request wasn\'t saved because the email was too long. '
        + 'Please forward just the teacher\'s message.';
    @TestVisible
    private static final String NOT_SAVED = 'This request wasn\'t saved. '
        + 'Please ask whoever manages Kvell at your center to check the permissions on its email address.';

    /**
     * ACCESS-51 (Greg: "Flag it. As suspicious"): mail from someone who isn't an admin of the address's location
     * gets no reply and is saved nowhere; the support log keeps this line and the sender's address, nothing else.
     */
    @TestVisible
    private static final String SUSPICIOUS = 'Suspicious mail to a location\'s Kvell address from a sender who is not its admin: ';
    @TestVisible
    private static final String SUSPICIOUS_WHERE = 'Suspicious mail';
    /** ACCESS-51: the most such lines an hour, so a flood of mail can't fill the support log. */
    @TestVisible
    private static final Integer SUSPICIOUS_PER_HOUR = 20;

    /** ACCESS-50: why mail was dropped unanswered, as the support log keeps it (nothing of the message). */
    @TestVisible
    private static final String UNKNOWN_ADDRESS = 'Mail came to an address no location has as its Kvell address. Dropped.';
    @TestVisible
    private static final String SHARED_ADDRESS = 'Mail came to an address two locations share as their Kvell address. Dropped; give each its own.';


    /** LEAVE-82: what every sender who isn't an admin is told, once a location takes teachers' mail. */
    @TestVisible
    private static final String THANKS = 'Thanks. If this is a time-off request from a staff member, the office will see it.';
    /** LEAVE-82: the most requests one teacher's own address makes in a day, as the form (FORM-9). */
    @TestVisible
    private static final Integer PER_TEACHER_PER_DAY = 3;

    public Messaging.InboundEmailResult handleInboundEmail(Messaging.InboundEmail email, Messaging.InboundEnvelope envelope) {
        Messaging.InboundEmailResult result = new Messaging.InboundEmailResult();
        if (email == null) {
            result.success = false;
            return result;
        }
        String sender = email.fromAddress;
        // ACCESS-50 (D242): the address it was delivered to names its one location; otherwise it is dropped,
        // unanswered, and only the support log says so.
        List<Id> holders = new ByAddress().locations(envelope == null ? null : envelope.toAddress);
        Id here = holders.size() == 1 ? holders[0] : null;
        String dropped = holders.isEmpty() ? UNKNOWN_ADDRESS : holders.size() > 1 ? SHARED_ADDRESS : null;
        if (dropped != null) {
            KvellAnswers.supportLine('Kvell email address', dropped, 50);
            result.success = true;
            return result;
        }
        Set<Id> forwarders = admins(sender);
        // LEAVE-82: with this location taking teachers' own mail, anyone else's is taken or dropped, and thanked alike.
        if (forwarders.isEmpty() && new AsTeacher().taken(here)) {
            try {
                new AsTeacher().save(sender, requestText(email), here);
            } catch (Exception e) {
                // Not saved; the reply is the same whatever happened, so it tells nothing.
                System.debug(LoggingLevel.WARN, 'A teacher\'s email was not saved: ' + e.getTypeName());
            }
            thank(email, sender);
            result.success = true;
            return result;
        }
        // ACCESS-51: not an admin here, or an admin who can't open this location: flagged as suspicious, never answered.
        if (forwarders.isEmpty() || !KvellLocations.openTo(forwarders).contains(here)) {
            flagSuspicious(sender);
            result.success = true;
            return result;
        }
        String refusal = null;
        String text = requestText(email);
        if (refusal == null && String.isBlank(text)) {
            refusal = NO_TEXT;
        } else if (refusal == null && text.length() > MAX_TEXT) {
            refusal = TOO_LARGE;
        }
        if (refusal == null) {
            try {
                Kvell_Request__c request = new Kvell_Request__c(
                    Center__c = here, Source__c = 'Email', Status__c = 'New', Text__c = text, From__c = KvellText.clip(sender.trim(), 255)
                );
                if (KvellAccessStore.movedOver()) new Forwarded().save(request);
                else Database.insert(request, AccessLevel.USER_MODE);
            } catch (Exception e) {
                refusal = NOT_SAVED;
            }
        }
        // A refused email gets Salesforce's reply to the sender holding these words (success false).
        result.success = refusal == null;
        result.message = refusal;
        return result;
    }

    /**
     * ACCESS-51: one support-log line that suspicious mail came, with the sender's address (cut to 254) so an
     * admin can tell a coworker on the wrong account from a stranger; never its subject, text or attachments,
     * nor the location's own address. At most SUSPICIOUS_PER_HOUR an hour.
     */
    private static void flagSuspicious(String sender) {
        String who = String.isBlank(sender) ? '(none given)' : KvellText.clip(sender.trim(), 254);
        KvellAnswers.supportLine(SUSPICIOUS_WHERE, SUSPICIOUS + who, SUSPICIOUS_PER_HOUR);
    }

    /**
     * ACCESS-50 (D242): the locations whose own Kvell address this is (compared without case), at most two:
     * one is the location the mail is for; none, or two, and it is dropped. Without sharing: which address
     * is whose is a check, never shown, whatever the user this runs as can see.
     */
    private without sharing class ByAddress {
        List<Id> locations(String address) {
            List<Id> ids = new List<Id>();
            if (String.isBlank(address)) return ids;
            String wanted = address.trim();
            for (Kvell_Center__c c : [SELECT Id FROM Kvell_Center__c WHERE Kvell_Email__c = :wanted WITH SYSTEM_MODE LIMIT 2]) ids.add(c.Id);
            return ids;
        }
    }

    /**
     * A forwarded request saved in a center moved over, once its forwarder is found to open the location. Without sharing:
     * with it, system mode or not, Salesforce asks whether the user the address runs as may add to that location.
     */
    private without sharing class Forwarded {
        void save(Kvell_Request__c request) {
            Database.insert(request, AccessLevel.SYSTEM_MODE);
        }
    }

    /**
     * LEAVE-82: a teacher's own email, matched by address (compared without case) to exactly one active
     * teacher among every location's; saved only when that teacher is at the location whose address it came
     * to (ACCESS-50), which takes teachers' mail, and they haven't reached the day's limit. Someone with several jobs (DATA-69) has one
     * address at all of them (DATA-81) and is one teacher here: the request is for their job at that location, and the day's limit is for all
     * their jobs. Who has several is asked only when more than one teacher has the address. Without sharing to find the teacher, never shown; saved as the user
     * the address runs as (user mode, ACCESS-5), or in system mode in a center moved over.
     */
    @TestVisible
    private without sharing class AsTeacher {
        /** More teachers than this with one address are nobody: far more than anyone has jobs. */
        private final Integer MOST_WITH_ONE = 200;

        /** Whether this location takes teachers' own mail. */
        Boolean taken(Id here) {
            return [SELECT COUNT() FROM Kvell_Center__c WHERE Id = :here AND Teachers_Email__c = true WITH SYSTEM_MODE] > 0;
        }

        void save(String sender, String text, Id here) {
            if (String.isBlank(sender) || String.isBlank(text)) return;
            String address = sender.trim();
            Integer most = MOST_WITH_ONE + 1;
            List<Kvell_Teacher__c> found = [
                SELECT Id, Center__c, Center__r.Teachers_Email__c FROM Kvell_Teacher__c
                WHERE Email__c = :address AND Active__c = true AND (Inactive_From__c = null OR Inactive_From__c > TODAY)
                WITH SYSTEM_MODE LIMIT :most
            ];
            Kvell_Teacher__c teacher = null;
            for (Kvell_Teacher__c t : found) if (t.Center__c == here) teacher = t;
            if (teacher == null || teacher.Center__r.Teachers_Email__c != true || found.size() == most) return;
            Set<Id> jobs = new Set<Id>{ teacher.Id };
            if (found.size() > 1) {
                KvellPersonJobs.forget();
                if (!KvellPersonJobs.areReadable()) return;
                jobs.addAll(KvellPersonJobs.sameAs(teacher.Id));
                for (Kvell_Teacher__c t : found) if (!jobs.contains(t.Id)) return;
            }
            Integer today = [
                SELECT COUNT() FROM Kvell_Request__c WHERE Teacher__c IN :jobs AND Source__c = 'Teacher email' AND CreatedDate = TODAY WITH SYSTEM_MODE
            ];
            if (today >= PER_TEACHER_PER_DAY) return;
            Database.insert(new Kvell_Request__c(
                Center__c = teacher.Center__c, Teacher__c = teacher.Id, Source__c = 'Teacher email', Status__c = 'New',
                Text__c = KvellText.clip(text, MAX_TEXT), From__c = KvellText.clip(address, 255)
            ), KvellAccessStore.movedOver() ? AccessLevel.SYSTEM_MODE : AccessLevel.USER_MODE);
        }
    }

    /**
     * LEAVE-82: the same reply to every sender who isn't an admin, saved or not. Never to an automatic
     * message (an out-of-office reply, a bounce, a list), so two mail systems never answer each other.
     */
    private static void thank(Messaging.InboundEmail email, String sender) {
        if (String.isBlank(sender) || automatic(email, sender)) return;
        // Only from the center's shared address: never an admin's name or address to a stranger, and an org
        // that set none up spends none of its day's emails on replies.
        Id fromId = replyFrom();
        if (fromId == null) return;
        replies++;
        try {
            Messaging.reserveSingleEmailCapacity(1);
            Messaging.SingleEmailMessage reply = new Messaging.SingleEmailMessage();
            reply.setOrgWideEmailAddressId(fromId);
            reply.setToAddresses(new List<String>{ sender.trim() });
            String subject = email.subject == null ? '' : email.subject.normalizeSpace();
            reply.setSubject(String.isBlank(subject) ? 'Your time-off request' : 'Re: ' + subject);
            reply.setPlainTextBody(THANKS);
            if (String.isNotBlank(email.messageId)) reply.setInReplyTo(email.messageId);
            reply.setSaveAsActivity(false);
            reply.setUseSignature(false);
            Messaging.sendEmail(new List<Messaging.SingleEmailMessage>{ reply }, false);
        } catch (Exception e) {
            // Out of the day's emails, or none allowed: the request is still saved; only the reply is lost.
            System.debug(LoggingLevel.WARN, 'No reply sent: ' + e.getTypeName());
        }
    }

    /**
     * LEAVE-82: the shared address replies come from, an organization-wide email address named "Kvell"
     * (salesforce/skills/deploy-to-org, step 4a), or null when there is none.
     */
    private static Id replyFrom() {
        if (Test.isRunningTest()) return replyFromForTest;
        List<OrgWideEmailAddress> found = [SELECT Id FROM OrgWideEmailAddress WHERE DisplayName = :REPLY_NAME WITH SYSTEM_MODE ORDER BY CreatedDate LIMIT 1];
        return found.isEmpty() ? null : found[0].Id;
    }

    /** The name the shared address is given in Setup. */
    @TestVisible
    private static final String REPLY_NAME = 'Kvell';

    /** For tests, which can't make an organization-wide address: the one replies come from, if any. */
    @TestVisible
    private static Id replyFromForTest;

    /** For tests: how many replies were sent (tried: whether the org may send email is its own setting). */
    @TestVisible
    private static Integer replies = 0;

    /** An automatic message: said so in its headers, or from a mail system's own address. */
    @TestVisible
    private static Boolean automatic(Messaging.InboundEmail email, String sender) {
        String local = sender.trim().substringBefore('@').toLowerCase();
        if (new Set<String>{ 'mailer-daemon', 'postmaster', 'noreply', 'no-reply', 'do-not-reply', 'donotreply' }.contains(local)) return true;
        for (Messaging.InboundEmail.Header h : email.headers == null ? new List<Messaging.InboundEmail.Header>() : email.headers) {
            String name = h.name == null ? '' : h.name.trim().toLowerCase();
            String value = h.value == null ? '' : h.value.trim().toLowerCase();
            if (name == 'auto-submitted' && value != 'no') return true;
            if (name == 'precedence' && new Set<String>{ 'bulk', 'junk', 'list', 'auto_reply' }.contains(value)) return true;
            if (name == 'list-id' || name == 'x-autoreply' || name == 'x-autorespond') return true;
        }
        return false;
    }

    /**
     * The active Salesforce users holding Kvell Admin whose address sent it (compared without case):
     * none, and it isn't taken. KvellAccess answers, without sharing: who holds the set (ACCESS-1, ACCESS-25)
     * is a check, never shown, and the user the address runs as need not be able to see other users.
     */
    @TestVisible
    private static Set<Id> admins(String address) {
        if (String.isBlank(address)) return new Set<Id>();
        // Read once a transaction, so a run of mail costs no query per email.
        if (adminsByEmail == null) adminsByEmail = KvellAccess.holdersByEmail(KvellAccess.ADMIN_SET);
        Set<Id> found = adminsByEmail.get(address.trim().toLowerCase());
        return found == null ? new Set<Id>() : found.clone();
    }

    /** The Kvell admins by email address, read once a transaction (admins). */
    private static Map<String, Set<Id>> adminsByEmail;

    /** Forgets the admins read, for a test that changes who holds Kvell Admin after mail was handled. */
    @TestVisible
    private static void forgetAdmins() {
        adminsByEmail = null;
    }

    /**
     * What the request keeps: the subject line, then the body as text (the HTML one turned into text
     * when there is no plain one). The forwarded lines stay in the body as they came. The forwarder's
     * own From and Date lines are left out, so the screen's reading finds the teacher's From line, and
     * counts "tomorrow" from the day the request arrived when the teacher's own Date line is missing.
     * Empty when there is no text in the body.
     */
    @TestVisible
    private static String requestText(Messaging.InboundEmail email) {
        String body = String.isNotBlank(email.plainTextBody) ? email.plainTextBody : htmlToText(email.htmlBody);
        body = body == null ? '' : body.replace('\r\n', '\n').replace('\r', '\n').trim();
        if (String.isBlank(body)) {
            return '';
        }
        String subject = email.subject == null ? '' : email.subject.normalizeSpace();
        return (String.isBlank(subject) ? '' : 'Subject: ' + subject + '\n\n') + body;
    }

    /** An HTML body as text: no styles, scripts or tags, its characters decoded, each block or list item on a line of its own. */
    @TestVisible
    private static String htmlToText(String html) {
        if (String.isBlank(html)) {
            return '';
        }
        String text = html.replaceAll('(?is)<(style|script|head)\\b.*?</\\1\\s*>', ' ');
        text = text.replaceAll('(?is)<!--.*?-->', ' ');
        text = text.replaceAll('[\\r\\n\\t]+', ' ');
        text = text.replaceAll('(?i)<br\\s*/?>', '\n');
        text = text.replaceAll('(?i)</?(p|div|tr|li|ul|ol|h[1-6]|blockquote|table)\\b[^>]*>', '\n');
        text = text.replaceAll('<[^>]*>', '');
        text = text.unescapeHtml4().replace(' ', ' ');
        text = text.replaceAll('[ ]{2,}', ' ').replaceAll(' *\n *', '\n').replaceAll('\n{2,}', '\n');
        return text.trim();
    }
}
