/**
 * Tests for KvellRequestEmail, Kvell's email address (D65). Every person, address and message here
 * is invented. They run in Kvell's org on every deploy (salesforce/skills/deploy-to-org). The comment above each
 * test names the protocol statements it proves (docs/protocol/README.md).
 */
@IsTest
private class KvellRequestEmailTest {
    private static final String ADMIN_ADDRESS = 'kvell.forwarder@example.invalid';
    private static final String FORWARDED = 'Can you add this?\n\n---------- Forwarded message ---------\n'
        + 'From: Ana Example <ana@center.example.invalid>\nDate: Mon, Dec 7, 2026 at 6:10 AM\nSubject: Out today\n'
        + 'To: <office@center.example.invalid>\n\nI am sick and will be out today and tomorrow.';

    @TestSetup
    static void makeCenter() {
        KvellTestLocations.here();
    }

    /** A user with the given address; with Kvell Admin when kvell is true. Made before any Kvell record (MIXED_DML_OPERATION). */
    private static User user(String address, Boolean kvell) {
        Profile standard = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
        User u = new User(
            Alias = 'kvmail', Email = address, EmailEncodingKey = 'UTF-8',
            LastName = 'Example', LanguageLocaleKey = 'en_US', LocaleSidKey = 'en_US',
            ProfileId = standard.Id, TimeZoneSidKey = 'America/New_York',
            Username = 'kvell.mail.' + Crypto.getRandomInteger() + '@example.invalid'
        );
        insert u;
        if (kvell) {
            PermissionSet admins = [SELECT Id FROM PermissionSet WHERE Name = 'Kvell_Admin'];
            insert new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = admins.Id);
        }
        return u;
    }

    private static Messaging.InboundEmail email(String fromAddress, String subject, String plain, String html) {
        Messaging.InboundEmail e = new Messaging.InboundEmail();
        e.fromAddress = fromAddress;
        e.subject = subject;
        e.plainTextBody = plain;
        e.htmlBody = html;
        return e;
    }

    /** The email handled as the user the address runs as. */
    private static Messaging.InboundEmailResult handle(User runsAs, Messaging.InboundEmail e) {
        Messaging.InboundEmailResult result;
        Messaging.InboundEnvelope envelope = new Messaging.InboundEnvelope();
        envelope.fromAddress = e.fromAddress;
        envelope.toAddress = 'kvell@example.invalid';
        System.runAs(runsAs) {
            result = new KvellRequestEmail().handleInboundEmail(e, envelope);
        }
        return result;
    }

    private static List<Kvell_Request__c> requests() {
        return [
            SELECT Source__c, Status__c, Text__c, From__c, Teacher__c, Kind__c, Start_Date__c, End_Date__c,
                Start_Time__c, End_Time__c, Checked__c, Replaces__c, Separate__c
            FROM Kvell_Request__c
        ];
    }

    // ACCESS-25 LEAVE-50
    @IsTest
    static void anAdminsForwardedEmailBecomesOneNewRequestWithNothingGuessed() {
        User admin = user(ADMIN_ADDRESS, true);
        Messaging.InboundEmailResult result = handle(admin, email('  Kvell.Forwarder@EXAMPLE.invalid ', 'Fwd:   Out   today', FORWARDED, '<p>ignored</p>'));
        System.assertEquals(true, result.success, 'an admin, by the address on their user without regard to case, is taken');
        System.assertEquals(null, result.message, 'nothing is replied when it is taken');
        List<Kvell_Request__c> saved = requests();
        System.assertEquals(1, saved.size(), 'one request');
        Kvell_Request__c r = saved[0];
        System.assertEquals('Email', r.Source__c, 'forwarded by email');
        System.assertEquals('New', r.Status__c, 'new, to process');
        System.assertEquals('Subject: Fwd: Out today\n\n' + FORWARDED, r.Text__c, 'the subject, then the plain text with the forwarded lines kept');
        System.assertEquals('Kvell.Forwarder@EXAMPLE.invalid', r.From__c, 'the address it was forwarded from');
        System.assertEquals(null, r.Teacher__c, 'no teacher guessed');
        System.assertEquals(null, r.Kind__c, 'no kind guessed');
        System.assertEquals(null, r.Start_Date__c, 'no first day guessed');
        System.assertEquals(null, r.End_Date__c, 'no last day guessed');
        System.assertEquals(null, r.Start_Time__c, 'no start time guessed');
        System.assertEquals(null, r.End_Time__c, 'no end time guessed');
        System.assertEquals(false, r.Checked__c, 'not checked');
        System.assertEquals(null, r.Replaces__c, 'not linked');
        System.assertEquals(false, r.Separate__c, 'not answered');
    }

    // LEAVE-50
    @IsTest
    static void anHtmlOnlyEmailIsKeptAsTextWithNoSubjectLineWhenThereIsNone() {
        User admin = user(ADMIN_ADDRESS, true);
        String html = '<html><head><style>p { color: red; }</style></head><body><div>Please add:</div>'
            + '<!-- a note --><blockquote>From: Ben Example &lt;ben@center.example.invalid&gt;<br>Date: Dec 7, 2026<br/>'
            + '<ul><li>Out Dec 9&nbsp;&ndash; Dec 11</li><li>Vacation &amp; trip</li></ul></blockquote><script>x()</script></body></html>';
        Messaging.InboundEmailResult result = handle(admin, email(ADMIN_ADDRESS, null, '  \r\n ', html));
        System.assertEquals(true, result.success, 'taken');
        System.assertEquals(
            'Please add:\nFrom: Ben Example <ben@center.example.invalid>\nDate: Dec 7, 2026\nOut Dec 9 – Dec 11\nVacation & trip',
            requests()[0].Text__c,
            'the HTML as text, characters decoded, each line and list item on a line of its own, no style, script or note'
        );
        System.assertEquals('', KvellRequestEmail.htmlToText(null), 'no HTML is no text');
    }

    // ACCESS-25 LEAVE-51
    @IsTest
    static void mailFromAnyoneButAnActiveAdminIsRefusedInAReplyAndNothingIsSaved() {
        User admin = user(ADMIN_ADDRESS, true);
        User staff = user('kvell.staff@example.invalid', false);
        User former = user('kvell.former@example.invalid', true);
        former.IsActive = false;
        update former;
        for (String sender : new List<String>{ 'kvell.staff@example.invalid', 'kvell.former@example.invalid', 'stranger@elsewhere.example.invalid', '', null }) {
            Messaging.InboundEmailResult result = handle(admin, email(sender, 'Out', FORWARDED, null));
            System.assertEquals(false, result.success, 'refused: ' + sender);
            System.assertEquals(KvellRequestEmail.NOT_ALLOWED, result.message, 'said in plain words: ' + sender);
        }
        Messaging.InboundEmailResult none = new KvellRequestEmail().handleInboundEmail(null, null);
        System.assertEquals(false, none.success, 'no email at all is refused');
        System.assertEquals(0, requests().size(), 'nothing saved from refused mail');
        System.assert(staff.Id != null, 'the staff user exists, without Kvell Admin');
    }

    // LEAVE-51
    @IsTest
    static void mailWithNoTextIsRefusedInAReplyAndNothingIsSaved() {
        User admin = user(ADMIN_ADDRESS, true);
        for (Messaging.InboundEmail e : new List<Messaging.InboundEmail>{
            email(ADMIN_ADDRESS, 'Out tomorrow', null, null),
            email(ADMIN_ADDRESS, 'Out tomorrow', ' \n ', '<div> <br> &nbsp; </div><style>p {}</style>')
        }) {
            Messaging.InboundEmailResult result = handle(admin, e);
            System.assertEquals(false, result.success, 'refused');
            System.assertEquals(KvellRequestEmail.NO_TEXT, result.message, 'said in plain words');
        }
        System.assertEquals(0, requests().size(), 'nothing saved');
    }

    // LEAVE-51
    @IsTest
    static void mailWithTooMuchTextIsRefusedInAReplyAndTheMostThatFitsIsTaken() {
        User admin = user(ADMIN_ADDRESS, true);
        String subjectLine = 'Subject: Out\n\n';
        String fits = 'x'.repeat(KvellRequestEmail.MAX_TEXT - subjectLine.length());
        Messaging.InboundEmailResult tooLong = handle(admin, email(ADMIN_ADDRESS, 'Out', fits + 'x', null));
        System.assertEquals(false, tooLong.success, 'over 32,000 characters is refused');
        System.assertEquals(KvellRequestEmail.TOO_LARGE, tooLong.message, 'said in plain words');
        System.assertEquals(0, requests().size(), 'nothing saved');
        Messaging.InboundEmailResult justFits = handle(admin, email(ADMIN_ADDRESS, 'Out', fits, null));
        System.assertEquals(true, justFits.success, '32,000 characters is taken');
        System.assertEquals(KvellRequestEmail.MAX_TEXT, requests()[0].Text__c.length(), 'kept whole');
    }

    // ACCESS-25 ACCESS-5
    @IsTest
    static void anAddressRunningAsSomeoneWithoutKvellAdminSavesNothing() {
        user(ADMIN_ADDRESS, true);
        User staff = user('kvell.staff@example.invalid', false);
        Messaging.InboundEmailResult result = handle(staff, email(ADMIN_ADDRESS, 'Out', FORWARDED, null));
        System.assertEquals(false, result.success, 'refused');
        System.assertEquals(KvellRequestEmail.NOT_SAVED, result.message, 'said in plain words, pointing at the address\'s setup');
        System.assertEquals(0, requests().size(), 'nothing saved');
    }

    // ACCESS-26
    @IsTest
    static void attachmentsAreNeverKept() {
        User admin = user(ADMIN_ADDRESS, true);
        Messaging.InboundEmail e = email(ADMIN_ADDRESS, 'Out', 'Out Dec 9, note attached.', null);
        Messaging.InboundEmail.BinaryAttachment file = new Messaging.InboundEmail.BinaryAttachment();
        file.fileName = 'note.pdf';
        file.body = Blob.valueOf('Private attachment 5521');
        e.binaryAttachments = new List<Messaging.InboundEmail.BinaryAttachment>{ file };
        Messaging.InboundEmail.TextAttachment note = new Messaging.InboundEmail.TextAttachment();
        note.fileName = 'note.txt';
        note.body = 'Private attachment 5522';
        e.textAttachments = new List<Messaging.InboundEmail.TextAttachment>{ note };
        Messaging.InboundEmailResult result = handle(admin, e);
        System.assertEquals(true, result.success, 'the email itself is taken');
        System.assertEquals('Subject: Out\n\nOut Dec 9, note attached.', requests()[0].Text__c, 'only its text, no attachment');
        System.assertEquals(0, [SELECT COUNT() FROM ContentVersion], 'no file kept');
        System.assertEquals(0, [SELECT COUNT() FROM Attachment], 'no attachment kept');
    }

    // SHOW-178: the sender is cut as Salesforce counts, never through an emoji.
    @IsTest
    static void aLongSenderIsCutWithoutSplittingAnEmoji() {
        String seedling = '\uD83C\uDF31';
        System.assertEquals(seedling.repeat(255), KvellRequestEmail.clip(seedling.repeat(300), 255), '255 emoji are 255 characters');
        System.assertEquals('x' + seedling.repeat(2), KvellRequestEmail.clip('x' + seedling.repeat(3), 3), 'never half an emoji');
        System.assertEquals('short', KvellRequestEmail.clip('short', 255));
    }
}
