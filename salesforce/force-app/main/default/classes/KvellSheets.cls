/**
 * KIND-8, KIND-9 (docs/protocol/kinds.md): which department sheet a location has (Sheet__c). Blank means early childhood; it
 * is never changed once the location has rooms or teachers; and only one Kvell knows is taken. Asked by the KvellCenter
 * trigger, so it holds for Kvell's door and Salesforce's own pages alike. As memoryDoor's meetsSheet and the Rust keeper's
 * sheet.rs.
 */
public with sharing class KvellSheets {
    /** The sheets Kvell ships beside early childhood's, which is kept as blank: none yet (scripts/kinds.test.js). */
    @TestVisible
    private static Set<String> shipped = new Set<String>{};

    public static final String UNKNOWN = 'Kvell doesn\'t know that department sheet. Nothing was saved.';

    /** The locations about to be saved, with what each held before (null when they are being added): refused in words. */
    public static void check(List<SObject> locations, Map<Id, SObject> before) {
        List<Kvell_Center__c> changing = new List<Kvell_Center__c>();
        List<Id> held = new List<Id>();
        for (Kvell_Center__c c : (List<Kvell_Center__c>) locations) {
            Kvell_Center__c was = before == null ? null : (Kvell_Center__c) before.get(c.Id);
            // equals: a sheet's name is told apart by its letters' case, as every keeper does.
            if (named(was).equals(named(c))) continue;
            changing.add(c);
            if (was != null) held.add(c.Id);
        }
        if (changing.isEmpty()) return;
        Set<Id> full = new Set<Id>();
        if (!held.isEmpty()) {
            for (AggregateResult r : [SELECT Center__c c FROM Kvell_Room__c WHERE Center__c IN :held WITH SYSTEM_MODE GROUP BY Center__c]) full.add((Id) r.get('c'));
            for (AggregateResult r : [SELECT Center__c c FROM Kvell_Teacher__c WHERE Center__c IN :held WITH SYSTEM_MODE GROUP BY Center__c]) full.add((Id) r.get('c'));
        }
        for (Kvell_Center__c c : changing) {
            if (full.contains(c.Id)) {
                c.addError('This ' + KvellAnswers.word('location', 'location') + ' has ' + KvellAnswers.word('rooms', 'rooms') + ' or '
                    + KvellAnswers.word('teachers', 'teachers') + ', so its department sheet can\'t be changed. Nothing was saved.', false);
            } else if (named(c) != '' && !isShipped(named(c))) {
                c.addError(UNKNOWN, false);
            }
        }
    }

    private static String named(Kvell_Center__c c) {
        return c == null || c.Sheet__c == null ? '' : c.Sheet__c.trim();
    }

    /** By its letters' case too. */
    private static Boolean isShipped(String name) {
        for (String one : shipped) if (one.equals(name)) return true;
        return false;
    }
}
