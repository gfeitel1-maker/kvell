/**
 * The teacher form's link for a location, for Kvell's Setup (D245, FORM-26, FORM-27): read it, or replace
 * it with a new one. The link is the form's site address and the location's key (FORM-25), kept in the
 * Kvell Form Link setting, which no permission set grants; only these two calls reach it, and only for an
 * active Kvell admin who can open the location. The site's guest has no access to this class (ACCESS-28).
 *
 * Every answer is { location, state, link, message }: state 'set' (link is the whole address), 'none' (a
 * form site, but no key, or one too short to open anything), or 'noSite' (no form site to give an address
 * for, whether or not there is a key);
 * message is null, except when replacing failed: then the answer is the link as it still is, and message
 * says it wasn't replaced, with a support code (Cloudflare and one computer answer 'elsewhere', FORM-28).
 */
public with sharing class KvellFormLink {
    /** The form's site (salesforce/skills/deploy-to-org/time-off-site). */
    @TestVisible
    private static final String SITE_NAME = 'Kvell_Time_Off';
    /** For tests, which can't make a site: its address, or null for none. */
    @TestVisible
    private static String siteForTest;
    @TestVisible
    private static final String REPLACED = 'Replaced the teacher form link';
    /** For tests: the save fails, with the new key in Salesforce's words, as some save errors repeat a value. */
    @TestVisible
    private static Boolean failForTest = false;


    /** FORM-26: the location's form link, as it is now. */
    @AuraEnabled
    public static Map<String, Object> readLink(String locationId) {
        return answer(allowed(locationId));
    }

    /**
     * FORM-27: a new key for the location, made by Crypto, saved over the old (whose link stops at once, with
     * any other line for the location), kept in the location's history with nothing of the key; answers the
     * new link.
     */
    @AuraEnabled
    public static Map<String, Object> replaceLink(String locationId) {
        Id here = allowed(locationId);
        List<Kvell_Form_Link__c> lines = linesOf(here);
        Kvell_Form_Link__c line = lines.isEmpty() ? new Kvell_Form_Link__c(Name = String.valueOf(here), Location__c = String.valueOf(here)) : lines.remove(0);
        line.Key__c = newKey();
        Savepoint before = Database.setSavepoint();
        try {
            if (!lines.isEmpty()) Database.delete(lines, AccessLevel.SYSTEM_MODE);
            Database.upsert(line, AccessLevel.SYSTEM_MODE);
            // The test's failure comes after the old lines are gone and the new key is saved, so the rollback is proven.
            if (Test.isRunningTest() && failForTest) throw new DmlException('duplicate value found: Key__c duplicates value on record with id: ' + line.Key__c);
            Database.insert(new Kvell_Change__c(
                Center__c = here, Label__c = REPLACED, Area__c = 'Setup', Action__c = 'Changed',
                // Undo can't bring an old key back: Kvell's door refuses a kind of record it doesn't write.
                Records__c = JSON.serialize(new List<Object>{ new Map<String, Object>{ 'o' => 'Kvell_Form_Link__c', 'op' => 'replace', 'id' => here } })
            ), AccessLevel.USER_MODE);
        } catch (Exception e) {
            Database.rollback(before);
            // Answered, never thrown: a throw would take the support log's line back with it.
            String code = KvellAnswers.supportLine(REPLACED, 'Saving the teacher form link failed: ' + e.getTypeName(), 50);
            String message = 'The form link wasn\'t replaced. Please try again. For support: ' + code + '.';
            Map<String, Object> asItWas;
            try {
                asItWas = answer(here);
            } catch (Exception again) {
                // Reading the link back failed too: answer the message alone, still without a throw.
                asItWas = new Map<String, Object>{ 'location' => here, 'state' => 'none', 'link' => null };
            }
            asItWas.put('message', message);
            return asItWas;
        }
        return answer(here);
    }

    /** A new key: 32 random bytes from Crypto, written URL-safe (43 characters). */
    @TestVisible
    private static String newKey() {
        return EncodingUtil.base64Encode(Crypto.generateAesKey(256)).replace('+', '-').replace('/', '_').replace('=', '');
    }

    /**
     * The location, when the signed-in person is an active Kvell admin who can open it; otherwise refused, in
     * the words used for a location that isn't there.
     */
    private static Id allowed(String locationId) {
        Boolean admin = KvellAccess.holders(KvellAccess.ADMIN_SET).contains(UserInfo.getUserId());
        Kvell_Center__c found = admin ? KvellLocations.named(KvellLocations.all(), locationId) : null;
        if (found == null) {
            // Someone without Kvell Admin can't read a location, nor so its words: Kvell's own word, never a query they can't run.
            throw KvellAnswers.refusal('That ' + (admin ? KvellAnswers.word('location', 'location') : 'location') + ' isn\'t available. Please reload the page.');
        }
        return found.Id;
    }

    /** The setting's lines for this location (its Id written either way), in name order. */
    private static List<Kvell_Form_Link__c> linesOf(Id here) {
        List<Kvell_Form_Link__c> found = new List<Kvell_Form_Link__c>();
        List<String> names = new List<String>(Kvell_Form_Link__c.getAll().keySet());
        names.sort();
        for (String name : names) {
            Kvell_Form_Link__c line = Kvell_Form_Link__c.getAll().get(name);
            if (KvellLocations.idOf(line.Location__c == null ? '' : line.Location__c.trim()) == here) found.add(line);
        }
        return found;
    }

    private static Map<String, Object> answer(Id here) {
        List<Kvell_Form_Link__c> lines = linesOf(here);
        String key = lines.isEmpty() ? null : lines[0].Key__c;
        // FORM-29: with no form site online that is said first, key or none: the site is the step to take.
        String site = siteAddress();
        String state = site == null ? 'noSite' : 'none';
        String link = null;
        if (site != null && key != null && key.length() >= KvellTimeOffForm.KEY_MIN) {
            state = 'set';
            link = site.removeEnd('/') + '?key=' + key;
        }
        return new Map<String, Object>{ 'location' => here, 'state' => state, 'link' => link, 'message' => null };
    }

    /** The form site's own address (its path included), or null when there is none. */
    private static String siteAddress() {
        if (Test.isRunningTest()) return siteForTest;
        try {
            List<Site> sites = [SELECT Id FROM Site WHERE Name = :SITE_NAME WITH SYSTEM_MODE LIMIT 1];
            if (sites.isEmpty()) return null;
            List<SiteDetail> details = [SELECT SecureUrl FROM SiteDetail WHERE DurableId = :sites[0].Id WITH SYSTEM_MODE LIMIT 1];
            return details.isEmpty() || String.isBlank(details[0].SecureUrl) ? null : details[0].SecureUrl;
        } catch (Exception e) {
            return null;
        }
    }
}
