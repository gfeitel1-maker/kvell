/**
 * Locations (D119, D126): a location is a Kvell_Center__c record, and every other record belongs to
 * one, either itself (Center__c) or through the teacher, room or special day it hangs off. This is
 * the one place that says which locations the signed-in admin can open, which one to use, and which
 * location a record belongs to. Locations are read as that admin (user mode, with sharing), so
 * whoever can't open one never meets it here; only where a record belongs is told whoever asks.
 */
public with sharing class KvellLocations {
    /** How each kind of record says its location. Support logs have none. */
    private static final Map<String, String> PATHS = new Map<String, String>{
        'Kvell_Center__c' => 'Id',
        'Kvell_Age_Group__c' => 'Center__c', 'Kvell_Room__c' => 'Center__c', 'Kvell_Teacher__c' => 'Center__c',
        'Kvell_Special_Day__c' => 'Center__c', 'Kvell_Program__c' => 'Center__c', 'Kvell_Program_Day__c' => 'Center__c',
        'Kvell_Message_Template__c' => 'Center__c', 'Kvell_Request__c' => 'Center__c', 'Kvell_Change__c' => 'Center__c',
        'Kvell_Room_Age_Group__c' => 'Room__r.Center__c', 'Kvell_Daily_Count__c' => 'Room__r.Center__c', 'Kvell_Override__c' => 'Room__r.Center__c',
        'Kvell_Usual_Block__c' => 'Teacher__r.Center__c', 'Kvell_Absence__c' => 'Teacher__r.Center__c',
        'Kvell_Cover__c' => 'Teacher__r.Center__c', 'Kvell_Message__c' => 'Teacher__r.Center__c',
        'Kvell_Special_Day_Room__c' => 'Special_Day__r.Center__c'
    };
    private static final Pattern AN_ID = Pattern.compile('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?');

    /** Every location the signed-in admin can open, by name. */
    public static List<Kvell_Center__c> all() {
        return [SELECT Id, Name, Time_Zone__c FROM Kvell_Center__c WITH USER_MODE ORDER BY Name, Id];
    }

    /** The location asked for, when the admin can open it; null otherwise. */
    public static Kvell_Center__c named(List<Kvell_Center__c> all, String id) {
        Id wanted = idOf(id);
        for (Kvell_Center__c c : all) if (c.Id == wanted) return c;
        return null;
    }

    /** The location to open: the one asked for, else the first by name; null when there is none yet. */
    public static Kvell_Center__c toOpen(List<Kvell_Center__c> all, String id) {
        Kvell_Center__c asked = named(all, id);
        return asked != null ? asked : all.isEmpty() ? null : all[0];
    }

    /** The only location; null when there are several or none, so nothing is ever guessed. */
    public static Kvell_Center__c only(List<Kvell_Center__c> all) {
        return all.size() == 1 ? all[0] : null;
    }

    /** A location's time zone, or the signed-in person's when it has none Salesforce knows. */
    public static String zoneOf(Kvell_Center__c c) {
        String zone = c == null ? null : c.Time_Zone__c;
        return String.isBlank(zone) || (TimeZone.getTimeZone(zone).getID() == 'GMT' && zone != 'GMT') ? UserInfo.getTimeZone().getID() : zone;
    }

    /** Records of this kind name their location themselves, so a new one is stamped with it. */
    public static Boolean ownsField(String o) {
        return PATHS.get(o) == 'Center__c';
    }

    /** Text as the Id of a Kvell record that belongs to a location, or null. */
    public static Id idOf(Object value) {
        String text = value == null ? '' : String.valueOf(value);
        if (!AN_ID.matcher(text).matches()) return null;
        try {
            Id id = Id.valueOf(text);
            return PATHS.containsKey(String.valueOf(id.getSObjectType())) ? id : null;
        } catch (Exception e) {
            return null; // not an Id, or not a kind of record this org has
        }
    }

    /**
     * The location each record belongs to, whoever asks (HIST-21): a record at a location the admin
     * can't open is found too, so a change naming it is refused like any other, and so is one removed
     * (still in the recycle bin), so the admin is told it was removed. One that isn't there is left out.
     */
    public static Map<Id, Id> of(Set<Id> ids) {
        return new Everywhere().of(ids);
    }

    /** DATA-41: a location with teachers or rooms isn't deleted, since everything in it, its history too, would go. */
    public static void keep(List<Kvell_Center__c> going) {
        Set<Id> inUse = new Everywhere().inUse(going);
        for (Kvell_Center__c c : going) {
            if (inUse.contains(c.Id)) c.addError('This location has teachers or rooms, so it can\'t be deleted: its history would go with it.');
        }
    }

    /** The only code here that looks past what the signed-in person can open: it answers ids, never shown to anyone. */
    private without sharing class Everywhere {
        Map<Id, Id> of(Set<Id> ids) {
            Map<String, Set<Id>> byKind = new Map<String, Set<Id>>();
            for (Id id : ids) {
                String o = String.valueOf(id.getSObjectType());
                if (!byKind.containsKey(o)) byKind.put(o, new Set<Id>());
                byKind.get(o).add(id);
            }
            Map<Id, Id> found = new Map<Id, Id>();
            for (String o : byKind.keySet()) {
                String path = PATHS.get(o);
                String parent = path.contains('.') ? path.substringBefore('.') : null;
                for (SObject r : Database.queryWithBinds(
                    'SELECT Id' + (path == 'Id' ? '' : ', ' + path) + ' FROM ' + o + ' WHERE Id IN :ids ALL ROWS',
                    new Map<String, Object>{ 'ids' => byKind.get(o) }, AccessLevel.SYSTEM_MODE
                )) {
                    found.put(r.Id, parent == null ? (Id) r.get(path) : (Id) r.getSObject(parent)?.get('Center__c'));
                }
            }
            return found;
        }

        Set<Id> inUse(List<Kvell_Center__c> locations) {
            Set<Id> found = new Set<Id>();
            for (AggregateResult r : [SELECT Center__c c FROM Kvell_Teacher__c WHERE Center__c IN :locations WITH SYSTEM_MODE GROUP BY Center__c]) found.add((Id) r.get('c'));
            for (AggregateResult r : [SELECT Center__c c FROM Kvell_Room__c WHERE Center__c IN :locations WITH SYSTEM_MODE GROUP BY Center__c]) found.add((Id) r.get('c'));
            return found;
        }
    }
}
