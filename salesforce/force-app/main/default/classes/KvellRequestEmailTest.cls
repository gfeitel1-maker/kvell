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

    // ACCESS-50 (D242): the location's own secret Kvell address, made up here.
    private static final String KVELL_ADDRESS = 'kvell@example.invalid';

    @TestSetup
    static void makeCenter() {
        update new Kvell_Center__c(Id = KvellTestLocations.here(), Kvell_Email__c = KVELL_ADDRESS);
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

    /** The email handled as the user the address runs as, delivered to the location's own address by its sender. */
    private static Messaging.InboundEmailResult handle(User runsAs, Messaging.InboundEmail e) {
        return handle(runsAs, e, KVELL_ADDRESS, e.fromAddress);
    }

    /** The same, delivered to this address, its envelope naming this sender. */
    private static Messaging.InboundEmailResult handle(User runsAs, Messaging.InboundEmail e, String to, String envelopeFrom) {
        Messaging.InboundEmailResult result;
        Messaging.InboundEnvelope envelope = new Messaging.InboundEnvelope();
        envelope.fromAddress = envelopeFrom;
        envelope.toAddress = to;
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

    // ACCESS-25 ACCESS-51
    @IsTest
    static void mailFromAnyoneButAnActiveAdminIsFlaggedAsSuspiciousUnansweredAndNothingIsSaved() {
        User admin = user(ADMIN_ADDRESS, true);
        User staff = user('kvell.staff@example.invalid', false);
        User former = user('kvell.former@example.invalid', true);
        former.IsActive = false;
        update former;
        List<String> senders = new List<String>{ 'kvell.staff@example.invalid', 'kvell.former@example.invalid', 'stranger@elsewhere.example.invalid', '', null };
        for (String sender : senders) {
            Messaging.InboundEmailResult result = handle(admin, email(sender, 'Out sick Friday', FORWARDED, null));
            System.assertEquals(true, result.success, 'nothing bounced: ' + sender);
            System.assertEquals(null, result.message, 'no reply at all: ' + sender);
        }
        List<Kvell_Support_Log__c> flagged = [SELECT Where__c, Detail__c FROM Kvell_Support_Log__c WHERE Where__c = :KvellRequestEmail.SUSPICIOUS_WHERE ORDER BY CreatedDate, Id];
        System.assertEquals(senders.size(), flagged.size(), 'one suspicious line each');
        for (Integer i = 0; i < senders.size(); i++) {
            String detail = flagged[i].Detail__c;
            System.assert(detail.contains(KvellRequestEmail.SUSPICIOUS), detail);
            System.assert(detail.contains(String.isBlank(senders[i]) ? '(none given)' : senders[i]), 'the sender\'s address: ' + detail);
            for (String part : new List<String>{ 'Out sick Friday', 'I am sick', 'Ana Example', KVELL_ADDRESS }) {
                System.assert(!detail.contains(part), 'no subject, text or the location\'s address: ' + part);
            }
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


    /** LEAVE-82: the location takes its teachers' own mail; Ana's address is hers alone, a shared one is two teachers'. */
    private static void teachersMail() {
        // After a user and a permission set assignment, Kvell's records go in as another transaction would (MIXED_DML).
        System.runAs(new User(Id = UserInfo.getUserId())) {
        Id here = KvellTestLocations.here();
        update new Kvell_Center__c(Id = here, Teachers_Email__c = true);
        insert new List<Kvell_Teacher__c>{
            new Kvell_Teacher__c(Center__c = here, Name = 'Ana Example', Role__c = 'Lead', Active__c = true, Email__c = 'ana@center.example.invalid'),
            new Kvell_Teacher__c(Center__c = here, Name = 'Old Example', Role__c = 'Lead', Active__c = false, Email__c = 'old@center.example.invalid'),
            new Kvell_Teacher__c(Center__c = here, Name = 'Twin One', Role__c = 'Assistant', Active__c = true, Email__c = 'shared@center.example.invalid'),
            new Kvell_Teacher__c(Center__c = here, Name = 'Twin Two', Role__c = 'Assistant', Active__c = true, Email__c = 'shared@center.example.invalid')
        };
        }
    }

    // LEAVE-82 ACCESS-25
    @IsTest
    static void aTeachersOwnEmailBecomesANewRequestForThemAndEverySenderIsThankedAlike() {
        User admin = user(ADMIN_ADDRESS, true);
        teachersMail();
        // The center's shared address (an organization-wide one, which a test can't make).
        KvellRequestEmail.replyFromForTest = '0D2000000000001AAA';
        Kvell_Teacher__c ana = [SELECT Id, Center__c FROM Kvell_Teacher__c WHERE Name = 'Ana Example'];
        for (String sender : new List<String>{ 'Ana@Center.Example.invalid', 'old@center.example.invalid', 'shared@center.example.invalid', 'stranger@elsewhere.example.invalid' }) {
            Messaging.InboundEmailResult result = handle(admin, email(sender, 'Out Wednesday', 'I need Wednesday off, Dec 9.', null));
            System.assertEquals(true, result.success, 'taken, and nothing bounced: ' + sender);
            System.assertEquals(null, result.message, 'no refusal said: ' + sender);
        }
        System.assertEquals(4, KvellRequestEmail.replies, 'every sender gets the same reply, saved or not');
        List<Kvell_Request__c> saved = requests();
        System.assertEquals(1, saved.size(), 'only the address of exactly one active teacher is saved');
        System.assertEquals('Teacher email', saved[0].Source__c, 'emailed by a teacher');
        System.assertEquals(ana.Id, saved[0].Teacher__c, 'linked to the teacher it matched');
        System.assertEquals('New', saved[0].Status__c, 'new, for an admin to decide');
        System.assertEquals('Subject: Out Wednesday\n\nI need Wednesday off, Dec 9.', saved[0].Text__c, 'the subject and text, nothing guessed');
        System.assertEquals(null, saved[0].Start_Date__c, 'no day guessed');
        System.assertEquals(ana.Center__c, [SELECT Center__c FROM Kvell_Request__c LIMIT 1].Center__c, 'at the teacher\'s location');
        // An admin still forwards, as ever.
        System.assertEquals(true, handle(admin, email(ADMIN_ADDRESS, 'Fwd: Out', FORWARDED, null)).success, 'an admin forwards');
        System.assertEquals('Email', [SELECT Source__c FROM Kvell_Request__c WHERE From__c = :ADMIN_ADDRESS].Source__c, 'forwarded by email');
    }

    // LEAVE-82 DATA-68
    @IsTest
    static void theOwnEmailOfSomeoneWhoHasNotStartedYetIsTakenToo() {
        User admin = user(ADMIN_ADDRESS, true);
        teachersMail();
        KvellRequestEmail.replyFromForTest = '0D2000000000001AAA';
        Kvell_Teacher__c ana = [SELECT Id FROM Kvell_Teacher__c WHERE Name = 'Ana Example'];
        ana.First_Day__c = Date.today().addDays(30);
        System.runAs(new User(Id = UserInfo.getUserId())) {
            update ana;
        }
        System.assertEquals(true, handle(admin, email('ana@center.example.invalid', 'Out Wednesday', 'I need Wednesday off, Dec 9.', null)).success, 'taken');
        List<Kvell_Request__c> saved = requests();
        System.assertEquals(1, saved.size(), 'saved: only someone who has left is not');
        System.assertEquals(ana.Id, saved[0].Teacher__c, 'linked to the teacher it matched');
    }

    // LEAVE-82
    @IsTest
    static void aTeachersOwnMailStopsAtTheDaysLimitAndIsTakenOnlyWhereTheLocationTakesIt() {
        User admin = user(ADMIN_ADDRESS, true);
        teachersMail();
        for (Integer i = 0; i < KvellRequestEmail.PER_TEACHER_PER_DAY + 1; i++) {
            handle(admin, email('ana@center.example.invalid', 'Out ' + i, 'Out on day ' + i, null));
        }
        System.assertEquals(KvellRequestEmail.PER_TEACHER_PER_DAY, requests().size(), 'at most the day\'s limit');
        // A second location that doesn't take teachers' mail: its own teacher's mail is dropped, and thanked.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            Id other = KvellTestLocations.add('Second Example', 'America/New_York');
            insert new Kvell_Teacher__c(Center__c = other, Name = 'Ben Example', Role__c = 'Lead', Active__c = true, Email__c = 'ben@center.example.invalid');
        }
        Messaging.InboundEmailResult result = handle(admin, email('ben@center.example.invalid', 'Out', 'Out Friday', null));
        System.assertEquals(true, result.success, 'thanked, not bounced');
        System.assertEquals(0, [SELECT COUNT() FROM Kvell_Request__c WHERE From__c = 'ben@center.example.invalid'], 'not saved');
    }

    // LEAVE-82 LEAVE-51
    @IsTest
    static void withNoLocationTakingTeachersMailOthersAreFlaggedAndAutomaticMailIsNeverAnswered() {
        User admin = user(ADMIN_ADDRESS, true);
        Messaging.InboundEmailResult result = handle(admin, email('ana@center.example.invalid', 'Out', 'Out Friday', null));
        System.assertEquals(true, result.success, 'flagged, not bounced (ACCESS-51)');
        System.assertEquals(null, result.message, 'no reply');
        System.assertEquals(0, requests().size(), 'nothing saved');
        Messaging.InboundEmail away = email('ana@center.example.invalid', 'Out of office', 'I am away', null);
        Messaging.InboundEmail.Header auto = new Messaging.InboundEmail.Header();
        auto.name = 'Auto-Submitted';
        auto.value = 'auto-replied';
        away.headers = new List<Messaging.InboundEmail.Header>{ auto };
        System.assertEquals(true, KvellRequestEmail.automatic(away, 'ana@center.example.invalid'), 'an out-of-office reply');
        System.assertEquals(true, KvellRequestEmail.automatic(email('x', null, 'x', null), 'MAILER-DAEMON@elsewhere.example.invalid'), 'a bounce');
        System.assertEquals(false, KvellRequestEmail.automatic(email('x', null, 'x', null), 'ana@center.example.invalid'), 'a person');
        teachersMail();
        handle(admin, email('ana@center.example.invalid', 'Out', 'Out Friday', null));
        System.assertEquals(0, KvellRequestEmail.replies, 'with no shared address set up, no reply is sent');
        System.assertEquals(1, requests().size(), 'the request is still saved');
        KvellRequestEmail.replyFromForTest = '0D2000000000001AAA';
        handle(admin, away);
        System.assertEquals(0, KvellRequestEmail.replies, 'an automatic message is never answered');
    }

    // ACCESS-50 ACCESS-25
    @IsTest
    static void mailToAnAddressNoLocationOrTwoHoldIsDroppedAndLoggedWithNothingOfIt() {
        User admin = user(ADMIN_ADDRESS, true);
        for (String to : new List<String>{ 'someone.else@example.invalid', '', null }) {
            Messaging.InboundEmailResult result = handle(admin, email(ADMIN_ADDRESS, 'Out', FORWARDED, null), to, ADMIN_ADDRESS);
            System.assertEquals(true, result.success, 'dropped, never bounced: ' + to);
            System.assertEquals(null, result.message, 'nothing said to anyone: ' + to);
        }
        // Two locations given the same address: dropped, and the log says so plainly.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            Id other = KvellTestLocations.add('Second Example', 'America/New_York');
            update new Kvell_Center__c(Id = other, Kvell_Email__c = KVELL_ADDRESS);
        }
        Messaging.InboundEmailResult shared = handle(admin, email(ADMIN_ADDRESS, 'Out', FORWARDED, null));
        System.assertEquals(true, shared.success);
        System.assertEquals(null, shared.message);
        System.assertEquals(0, requests().size(), 'nothing saved');
        List<Kvell_Support_Log__c> logged = [SELECT Where__c, Detail__c FROM Kvell_Support_Log__c ORDER BY CreatedDate, Id];
        System.assertEquals(4, logged.size(), 'one line in the support log each');
        for (Integer i = 0; i < logged.size(); i++) {
            Kvell_Support_Log__c line = logged[i];
            System.assertEquals('Kvell email address', line.Where__c);
            System.assert(line.Detail__c.contains(i < 3 ? KvellRequestEmail.UNKNOWN_ADDRESS : KvellRequestEmail.SHARED_ADDRESS), line.Detail__c);
            for (String part : new List<String>{ 'Ana', 'sick', 'Out', ADMIN_ADDRESS, KVELL_ADDRESS, 'someone.else' }) {
                System.assert(!line.Detail__c.containsIgnoreCase(part), 'the log holds nothing of the message: ' + part);
            }
        }
        System.assert(KvellRequestEmail.SHARED_ADDRESS.contains('two locations share'));
    }

    // ACCESS-50 ACCESS-49
    @IsTest
    static void anEnvelopeSenderRewrittenOnTheWayIsNoReasonToDropAnAdminsForward() {
        User admin = user(ADMIN_ADDRESS, true);
        // Forwarding (SRS) and mail gateways rewrite the envelope's sender; the From line is the admin's.
        for (String envelopeFrom : new List<String>{ 'SRS0=abcd=EF=example.invalid=kvell.forwarder@relay.example.invalid', 'prvs=0123456789=kvell.forwarder@example.invalid', null }) {
            System.assertEquals(true, handle(admin, email(ADMIN_ADDRESS, 'Out', FORWARDED, null), ' KVELL@Example.invalid ', envelopeFrom).success, 'envelope sender: ' + envelopeFrom);
        }
        System.assertEquals(3, requests().size(), 'each taken, at its own address without regard to case');
    }

    // ACCESS-50 LEAVE-82
    @IsTest
    static void eachLocationsMailActsOnlyOnItsOwnLocation() {
        User admin = user(ADMIN_ADDRESS, true);
        teachersMail();
        Id here = KvellTestLocations.here();
        Id other;
        System.runAs(new User(Id = UserInfo.getUserId())) {
            other = KvellTestLocations.add('Second Example', 'America/New_York');
            update new Kvell_Center__c(Id = other, Kvell_Email__c = 'second.madeup@example.invalid', Teachers_Email__c = true);
            insert new Kvell_Teacher__c(Center__c = other, Name = 'Ben Example', Role__c = 'Lead', Active__c = true, Email__c = 'ben@center.example.invalid');
        }
        // A teacher's own mail to the other location's address is not taken: she is here, not there.
        System.assertEquals(true, handle(admin, email('ana@center.example.invalid', 'Out', 'Out Friday', null), 'second.madeup@example.invalid', 'ana@center.example.invalid').success);
        System.assertEquals(0, requests().size(), 'never at another location');
        // To her own location's address, it is.
        handle(admin, email('ana@center.example.invalid', 'Out', 'Out Friday', null));
        System.assertEquals(here, [SELECT Center__c FROM Kvell_Request__c].Center__c);
        // An admin's forward to the second address is the second location's, whatever it names.
        handle(admin, email(ADMIN_ADDRESS, 'Fwd: Out', FORWARDED, null), 'second.madeup@example.invalid', ADMIN_ADDRESS);
        System.assertEquals(other, [SELECT Center__c FROM Kvell_Request__c WHERE Source__c = 'Email'].Center__c);
    }

    // ACCESS-51
    @IsTest
    static void suspiciousLinesStopAtTheHoursCapSoAFloodCanNotFillTheLog() {
        User admin = user(ADMIN_ADDRESS, true);
        for (Integer i = 0; i < KvellRequestEmail.SUSPICIOUS_PER_HOUR + 5; i++) {
            System.assertEquals(true, handle(admin, email('flood' + i + '@elsewhere.example.invalid', 'Out', 'Out', null)).success);
        }
        System.assertEquals(KvellRequestEmail.SUSPICIOUS_PER_HOUR, [SELECT COUNT() FROM Kvell_Support_Log__c WHERE Where__c = :KvellRequestEmail.SUSPICIOUS_WHERE]);
        System.assertEquals(0, requests().size());
    }
}
