/**
 * Kvell's email address (D65): an admin forwards a teacher's email to it, and it becomes a new
 * time-off request on the Time off screen. Only mail from an active Salesforce user who holds Kvell
 * Admin is taken (ACCESS-25); anything else, too large, or without text is refused in a reply in
 * plain words and nothing is saved (LEAVE-51). Attachments are never kept (ACCESS-26).
 *
 * Nothing is guessed here (D66): the request keeps the email's subject and text, with the forwarded
 * lines ("From:", "Date:") as they came, and the Time off screen reads the teacher, days and times
 * from that text when it is shown, marked unchecked, as it does for pasted text (LEAVE-50).
 *
 * The email service runs as the user its address names ("Context User" in Setup); the request is
 * saved as that user (user mode, ACCESS-5), so that user must hold Kvell Admin.
 */
public with sharing class KvellRequestEmail implements Messaging.InboundEmailHandler {
    /** The most text a request keeps, as Add request allows (LEAVE-13). */
    @TestVisible
    private static final Integer MAX_TEXT = 32000;
    /** The permission set whose active holders may forward to Kvell (ACCESS-1, ACCESS-25). */
    private static final String ADMIN_SET = 'Kvell_Admin';

    @TestVisible
    private static final String NOT_ALLOWED = 'Kvell did not take this email: it only takes requests forwarded by the center\'s Kvell admins, '
        + 'from the email address on their Salesforce user. Nothing was saved. If you are an admin, forward it from that address, '
        + 'or paste it on Kvell\'s Time off screen.';
    @TestVisible
    private static final String NO_TEXT = 'Kvell did not take this email: it has no text to read. Nothing was saved. '
        + 'Forward the email with its message in the body, not only as an attachment.';
    @TestVisible
    private static final String TOO_LARGE = 'Kvell did not take this email: its text is longer than 32,000 characters. Nothing was saved. '
        + 'Forward just the one email, or paste the part that matters on Kvell\'s Time off screen.';
    @TestVisible
    private static final String NOT_SAVED = 'Kvell could not save this email as a request. Nothing was saved. '
        + 'Ask whoever set up Kvell to check that its email address runs as a user with Kvell Admin.';

    public Messaging.InboundEmailResult handleInboundEmail(Messaging.InboundEmail email, Messaging.InboundEnvelope envelope) {
        Messaging.InboundEmailResult result = new Messaging.InboundEmailResult();
        String sender = email == null ? null : email.fromAddress;
        String refusal = !isAdmin(sender) ? NOT_ALLOWED : null;
        String text = refusal == null ? requestText(email) : null;
        if (refusal == null && String.isBlank(text)) {
            refusal = NO_TEXT;
        } else if (refusal == null && text.length() > MAX_TEXT) {
            refusal = TOO_LARGE;
        }
        if (refusal == null) {
            try {
                Database.insert(new Kvell_Request__c(
                    Source__c = 'Email', Status__c = 'New', Text__c = text, From__c = sender.trim().left(255)
                ), AccessLevel.USER_MODE);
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
     * The sender is an active Salesforce user holding Kvell Admin, by the address on their user
     * (compared without case). Read in system mode: who holds the set is a check, never shown, and
     * the user the address runs as need not be able to read other users' assignments.
     */
    @TestVisible
    private static Boolean isAdmin(String address) {
        if (String.isBlank(address)) {
            return false;
        }
        String wanted = address.trim();
        return [
            SELECT COUNT() FROM PermissionSetAssignment
            WHERE PermissionSet.Name = :ADMIN_SET AND Assignee.IsActive = true AND Assignee.Email = :wanted
            WITH SYSTEM_MODE
        ] > 0;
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
