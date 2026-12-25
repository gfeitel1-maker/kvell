/**
 * Locations (D119, D126): a location is a Kvell_Center__c record, and every other record belongs to
 * one, either itself (Center__c) or through the teacher, room or special day it hangs off. This is
 * the one place that says which locations the signed-in admin can open, which one to use, and which
 * location a record belongs to. Locations are read as that admin (user mode, with sharing), so
 * whoever can't open one never meets it here (ACCESS-42); only where a record belongs, and whether
 * there is any location at all, is told whoever asks. In a center moved over to People and access (none is
 * yet) the access question must open a location too (docs/engineering/access-salesforce.md, "What must ask").
 */
public with sharing class KvellLocations {
    /** How each kind of record says its location. Support logs have none. */
    private static final Map<String, String> PATHS = new Map<String, String>{
        'Kvell_Center__c' => 'Id',
        'Kvell_Age_Group__c' => 'Center__c', 'Kvell_Room__c' => 'Center__c', 'Kvell_Teacher__c' => 'Center__c',
        'Kvell_Special_Day__c' => 'Center__c', 'Kvell_Program__c' => 'Center__c', 'Kvell_Program_Day__c' => 'Center__c',
        'Kvell_Message_Template__c' => 'Center__c', 'Kvell_Request__c' => 'Center__c', 'Kvell_Change__c' => 'Center__c',
        'Kvell_Calendar_Event__c' => 'Center__c',
        'Kvell_Room_Age_Group__c' => 'Room__r.Center__c', 'Kvell_Daily_Count__c' => 'Room__r.Center__c', 'Kvell_Override__c' => 'Room__r.Center__c',
        'Kvell_Usual_Block__c' => 'Teacher__r.Center__c', 'Kvell_Absence__c' => 'Teacher__r.Center__c',
        'Kvell_Cover__c' => 'Teacher__r.Center__c', 'Kvell_Message__c' => 'Teacher__r.Center__c', 'Kvell_Day_Change__c' => 'Teacher__r.Center__c', 'Kvell_Meeting__c' => 'Teacher__r.Center__c',
        'Kvell_Special_Day_Room__c' => 'Special_Day__r.Center__c'
    };
    /** What someone is told when there are locations but none they can open (ACCESS-47). */
    public static final String NONE_TO_OPEN = 'You don\'t have access to Kvell. Please ask whoever manages it at your center.';

    /** Why a location isn't removed (DATA-41). */
    public static final String IN_USE = 'This location still has teachers, rooms or time-off requests, so it can\'t be removed.';

    @TestVisible
    private static Integer MOST_AT_ONCE = 2000; // records removed in one call
    /** What is in a location, each before anything it names (Salesforce won't remove a room while a cover names it). */
    private static final List<String> INSIDE = new List<String>{
        'Kvell_Cover__c', 'Kvell_Day_Change__c', 'Kvell_Meeting__c', 'Kvell_Usual_Block__c', 'Kvell_Special_Day_Room__c', 'Kvell_Program_Day__c', 'Kvell_Program__c', 'Kvell_Message__c', 'Kvell_Absence__c',
        'Kvell_Override__c', 'Kvell_Daily_Count__c', 'Kvell_Room_Age_Group__c', 'Kvell_Request__c', 'Kvell_Special_Day__c', 'Kvell_Teacher__c', 'Kvell_Room__c'
    };

    private static final Pattern AN_ID = Pattern.compile('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?');

    /** Every location the signed-in admin can open, by name. */
    public static List<Kvell_Center__c> all() {
        List<Kvell_Center__c> shown = [SELECT Id, Name, Time_Zone__c FROM Kvell_Center__c WITH USER_MODE ORDER BY Name, Id];
        if (!KvellAccessStore.movedOver()) return shown;
        Set<String> open = KvellAccessStore.opens();
        List<Kvell_Center__c> both = new List<Kvell_Center__c>();
        for (Kvell_Center__c c : shown) if (open.contains((String) c.Id)) both.add(c);
        return both;
    }

    /**
     * Whether the center is moved over and the access question doesn't open this location (null is none) to whoever is
     * signed in. For a read that isn't of a location all() gave; Salesforce's own sharing must still show them the records.
     */
    public static Boolean isRefused(Id location) {
        return KvellAccessStore.movedOver() && KvellAccessStore.may(new Map<String, Object>{ 'do' => 'open', 'part' => (String) location }) != 'yes';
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

    /**
     * ACCESS-47: there is a location, though the signed-in admin can open none: never taken for "none yet". Moved over, so is
     * having none yet for someone who couldn't add the first.
     */
    public static Boolean noneToOpen(List<Kvell_Center__c> all) {
        return all.isEmpty() && (any() || (KvellAccessStore.movedOver() && !KvellAccessStore.counts()));
    }

    /** There is a location at all, whoever asks. */
    public static Boolean any() {
        return new Everywhere().any();
    }

    /** The locations every one of these people can open and save at (a request is saved at one), whoever asks (LEAVE-76). */
    public static Set<Id> openTo(Set<Id> people) {
        return KvellAccessStore.movedOver() ? KvellAccessNow.openTo(people) : new Everywhere().openTo(people);
    }

    /** Which of these are kept to the people chosen (SETUP-100). */
    public static Set<Id> limited(List<Kvell_Center__c> locations) {
        return new Everywhere().limited(locations);
    }

    /**
     * ACCESS-44: a location added while another exists is kept to the people chosen, so nobody gets it
     * by accident; the first one is every Kvell admin's. Whoever adds it owns it, so always opens it.
     */
    public static void begin(List<Kvell_Center__c> coming) {
        Boolean first = !any();
        for (Kvell_Center__c c : coming) {
            if (!first) c.Only_People_Chosen__c = true;
            first = false;
        }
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

    /** How a record of this kind says its location, for a query. */
    public static String pathOf(String o) {
        return PATHS.get(o);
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

    /** DATA-41: a location with teachers, rooms or time-off requests isn't deleted, since everything in it, its history too, would go. */
    public static void keep(List<Kvell_Center__c> going) {
        Set<Id> inUse = new Everywhere().inUse(going);
        for (Kvell_Center__c c : going) {
            if (inUse.contains(c.Id)) c.addError(IN_USE);
        }
    }

    /**
     * ACCESS-48: a location and everything set up there, deleted past what the admin's own
     * permissions allow, so only after the door's checks (KvellDoor.removeLocation). DATA-41's
     * trigger refuses one that isn't empty.
     */
    public static void remove(Id location) {
        new Everywhere().remove(location);
    }

    /** IN_USE in the location's own words (KIND-13), for a removal asked through the door. */
    private static String inUseSaid() {
        return 'This ' + KvellAnswers.word('location', 'location') + ' still has ' + KvellAnswers.word('teachers', 'teachers') + ', '
            + KvellAnswers.word('rooms', 'rooms') + ' or time-off requests, so it can\'t be removed.';
    }

    /**
     * ACCESS-48: whether this location can be deleted now; refused when people or rooms are in it. One that is `untouched`,
     * opened from a Kvell file and not changed since, needn't be empty: it is emptied here. Salesforce removes only so many
     * records in one go, so a full one goes over several calls: false when there is more to remove.
     */
    public static Boolean readyToGo(Id location, Boolean untouched) {
        if (untouched && !new Everywhere().empty(location, MOST_AT_ONCE)) return false;
        if (!new Everywhere().inUse(new List<Kvell_Center__c>{ new Kvell_Center__c(Id = location) }).isEmpty()) throw new KvellDoor.RefusalException(inUseSaid());
        return true;
    }

    /** FILE-10: this location, or anything in it but these kinds, has been added or changed since, by whatever way (in that very second, by anyone else: HIST-3). */
    public static Boolean changedSince(Id location, Datetime since, Set<String> butNot) {
        for (String o : PATHS.keySet()) {
            if (o != 'Kvell_Change__c' && !butNot.contains(o) && new Everywhere().changedSince(location, since, o)) return true;
        }
        return false;
    }

    /** The time-off requests at this location. */
    public static Set<Id> requestsAt(Id location) {
        return new Everywhere().requestsAt(location);
    }

    /** The only code here that looks past what the signed-in person can open: it answers ids, never shown to anyone, and removes a location once the door has checked it may. */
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

        Boolean any() {
            return ![SELECT Id FROM Kvell_Center__c WITH SYSTEM_MODE LIMIT 1].isEmpty();
        }

        Set<Id> openTo(Set<Id> people) {
            Set<Id> open = new Map<Id, Kvell_Center__c>([SELECT Id FROM Kvell_Center__c WITH SYSTEM_MODE LIMIT 200]).keySet().clone();
            for (Id person : people) {
                Set<Id> theirs = new Set<Id>();
                for (UserRecordAccess r : [
                    SELECT RecordId FROM UserRecordAccess WHERE UserId = :person AND RecordId IN :open AND HasEditAccess = true WITH SYSTEM_MODE
                ]) theirs.add(r.RecordId);
                open.retainAll(theirs);
            }
            return people.isEmpty() ? new Set<Id>() : open;
        }

        Set<Id> limited(List<Kvell_Center__c> locations) {
            return new Map<Id, Kvell_Center__c>([SELECT Id FROM Kvell_Center__c WHERE Id IN :locations AND Only_People_Chosen__c = true WITH SYSTEM_MODE]).keySet();
        }

        void remove(Id location) {
            // Salesforce won't take a program with its location while a day names it, nor an age group while a program does.
            delete as system [SELECT Id FROM Kvell_Program_Day__c WHERE Center__c = :location WITH SYSTEM_MODE];
            delete as system [SELECT Id FROM Kvell_Program__c WHERE Center__c = :location WITH SYSTEM_MODE];
            delete as system new Kvell_Center__c(Id = location);
        }

        Boolean empty(Id location, Integer most) {
            for (String o : INSIDE) {
                List<SObject> rows = Database.queryWithBinds(
                    'SELECT Id FROM ' + o + ' WHERE ' + PATHS.get(o) + ' = :location ORDER BY Id DESC LIMIT :most', // the newest first, so nothing left names one gone
                    new Map<String, Object>{ 'location' => location, 'most' => most }, AccessLevel.SYSTEM_MODE
                );
                delete as system rows;
                most -= rows.size();
                if (most <= 0) return false;
            }
            return true;
        }

        // HIST-3: a save in the very second of `since` (Salesforce keeps whole seconds) counts too, unless it was the admin's own.
        Boolean changedSince(Id location, Datetime since, String o) {
            return Database.countQueryWithBinds(
                'SELECT COUNT() FROM ' + o + ' WHERE ' + PATHS.get(o) + ' = :location AND (LastModifiedDate > :since OR (LastModifiedDate = :since AND LastModifiedById != :me)) LIMIT 1',
                new Map<String, Object>{ 'location' => location, 'since' => since, 'me' => UserInfo.getUserId() }, AccessLevel.SYSTEM_MODE
            ) > 0;
        }

        Set<Id> requestsAt(Id location) {
            return new Map<Id, Kvell_Request__c>([SELECT Id FROM Kvell_Request__c WHERE Center__c = :location WITH SYSTEM_MODE]).keySet().clone();
        }

        Set<Id> inUse(List<Kvell_Center__c> locations) {
            Set<Id> found = new Set<Id>();
            for (AggregateResult r : [SELECT Center__c c FROM Kvell_Teacher__c WHERE Center__c IN :locations WITH SYSTEM_MODE GROUP BY Center__c]) found.add((Id) r.get('c'));
            for (AggregateResult r : [SELECT Center__c c FROM Kvell_Request__c WHERE Center__c IN :locations WITH SYSTEM_MODE GROUP BY Center__c]) found.add((Id) r.get('c'));
            for (AggregateResult r : [SELECT Center__c c FROM Kvell_Room__c WHERE Center__c IN :locations WITH SYSTEM_MODE GROUP BY Center__c]) found.add((Id) r.get('c'));
            return found;
        }
    }
}
