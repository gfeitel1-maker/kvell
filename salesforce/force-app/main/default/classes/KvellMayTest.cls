/**
 * The access question in Apex (KvellMay) against the table every keeper answers alike
 * (core/door/cases/staticresources/KvellAccessCases.json, here the static resource KvellAccessCases), and
 * what only Apex can get wrong: text compared without its capitals, casts, dates and Salesforce's limits.
 * Every name is invented.
 */
@IsTest
private class KvellMayTest {
    private static final String DAY = '2026-12-15';

    private static Map<String, Object> record(String text) {
        return (Map<String, Object>) JSON.deserializeUntyped(text);
    }

    /**
     * Dana (u1) and Jordan (u2) are super admins; Sam (u3) is in charge of Kids, Riley (u4) is let in to
     * Toddlers in December. The center has Kids, which has Toddlers; Pool is on its own.
     */
    private static Map<String, Object> center() {
        return record('{'
            + '"parts": [{ "Id": "c", "Under": null }, { "Id": "kids", "Under": "c" }, { "Id": "toddlers", "Under": "kids" }, { "Id": "pool" }],'
            + '"users": [{ "Id": "u1", "Person": "dana", "Super": true, "Removed": false }, { "Id": "u2", "Person": "jordan", "Super": true },'
            + ' { "Id": "u3", "Person": "sam", "Super": false }, { "Id": "u4", "Person": "riley" }],'
            + '"positions": [{ "Id": "h1", "Part": "kids", "Holders": [{ "User": "u3", "From": "2026-12-01", "To": null }] }],'
            + '"letIns": [{ "User": "u4", "Part": "toddlers", "From": "2026-12-01", "To": "2026-12-31" }]'
            + '}');
    }

    private static Map<String, Object> act(String what, String part) {
        return new Map<String, Object>{ 'do' => what, 'part' => part };
    }

    private static Map<String, Object> toUser(String what, String user) {
        return new Map<String, Object>{ 'do' => what, 'user' => user };
    }

    private static Map<String, Object> decide(String askedBy, String forPerson, String part) {
        return new Map<String, Object>{ 'do' => 'decide', 'askedBy' => askedBy, 'forPerson' => forPerson, 'part' => part };
    }

    private static Map<String, Object> decideSuper(String askedBy, String forPerson) {
        return new Map<String, Object>{ 'do' => 'decideSuper', 'askedBy' => askedBy, 'forPerson' => forPerson };
    }

    private static Map<String, Object> entry(Map<String, Object> center, String name, Integer i) {
        return (Map<String, Object>) ((List<Object>) center.get(name))[i];
    }

    /** What the table gives as a record, or null: Apex can't be handed anything else there, and a null is as unreadable. */
    private static Map<String, Object> recordOrNull(Object value) {
        return value instanceof Map<String, Object> ? (Map<String, Object>) value : null;
    }

    private static String textOrNull(Object value) {
        return value instanceof String ? (String) value : null;
    }

    // ACCESS-54 ACCESS-56 ACCESS-58 ACCESS-59: The table every keeper answers alike: each case that differs is listed.
    @IsTest
    static void everyCaseIsAnsweredAsTheTableSays() {
        StaticResource file = [SELECT Body FROM StaticResource WHERE Name = 'KvellAccessCases' LIMIT 1];
        Map<String, Object> table = record(file.Body.toString());
        Map<String, Object> centers = (Map<String, Object>) table.get('centers');
        List<Object> cases = (List<Object>) table.get('cases');
        Assert.isFalse(cases.isEmpty(), 'the table has no cases');
        List<String> wrong = new List<String>();
        for (Object one : cases) {
            Map<String, Object> c = (Map<String, Object>) one;
            String name = String.valueOf(c.get('name'));
            String centerName = textOrNull(c.get('center'));
            if (!centers.containsKey(centerName)) {
                wrong.add(name + ': the table has no center called ' + centerName);
                continue;
            }
            String expected = textOrNull(c.get('answer'));
            String said = KvellMay.may(recordOrNull(centers.get(centerName)), textOrNull(c.get('user')), recordOrNull(c.get('action')), textOrNull(c.get('day')));
            if (!said.equals(expected)) wrong.add(name + ': ' + said + ', not ' + expected);
        }
        Assert.areEqual('', String.join(wrong, '\n'), wrong.size() + ' of ' + cases.size() + ' cases differ');
    }

    /** What isn't text, or is empty, is asked about as text that names nothing. */
    private static void put(Set<String> found, Object id) {
        if (KvellMay.idOf(id) != null) found.add((String) id);
    }

    /**
     * opens and whoOpens ('open'), or asksFor ('ask'), against may, for every person and part any list of each table center names, and
     * some it doesn't, on the days its cases ask about whose turn it is (all at once would take more time than Salesforce allows a test).
     */
    private static void bothAnswerAsMayDoes(Integer turn, Integer turns) {
        answersAsMayDoes('open', turn, turns);
    }

    private static void answersAsMayDoes(String what, Integer turn, Integer turns) {
        Boolean isOpen = what == 'open';
        Map<String, Object> table = record([SELECT Body FROM StaticResource WHERE Name = 'KvellAccessCases' LIMIT 1].Body.toString());
        Map<String, Object> centers = (Map<String, Object>) table.get('centers');
        Map<String, Set<String>> days = new Map<String, Set<String>>();
        for (Object one : (List<Object>) table.get('cases')) {
            Map<String, Object> c = (Map<String, Object>) one;
            String name = textOrNull(c.get('center'));
            if (!days.containsKey(name)) days.put(name, new Set<String>());
            days.get(name).add(textOrNull(c.get('day')));
        }
        table = null;
        List<String> wrong = new List<String>();
        Integer asked = 0;
        Integer opened = 0;
        Integer place = 0;
        for (String name : centers.keySet()) {
            Map<String, Object> c = recordOrNull(centers.get(name));
            Set<String> parts = new Set<String>{ 'nowhere', '' };
            Set<String> people = new Set<String>{ 'nobody', '' };
            if (c != null) {
                for (Map<String, Object> part : KvellMay.records(c.get('parts'))) put(parts, part.get('Id'));
                for (Map<String, Object> user : KvellMay.records(c.get('users'))) put(people, user.get('Id'));
                for (Map<String, Object> position : KvellMay.records(c.get('positions'))) {
                    put(parts, position.get('Part'));
                    for (Map<String, Object> holder : KvellMay.records(position.get('Holders'))) put(people, holder.get('User'));
                }
                for (Map<String, Object> letIn : KvellMay.records(c.get('letIns'))) {
                    put(parts, letIn.get('Part'));
                    put(people, letIn.get('User'));
                }
            }
            Set<String> itsDays = days.containsKey(name) ? days.get(name) : new Set<String>{ DAY };
            for (String asOf : itsDays) {
                if (Math.mod(place++, turns) != turn) continue;
                Map<String, Set<String>> who = isOpen ? KvellMay.whoOpens(c, parts, asOf) : new Map<String, Set<String>>();
                if (isOpen && !who.keySet().equals(parts)) wrong.add(name + ' on ' + asOf + ': asked of ' + parts + ', told of ' + who.keySet());
                for (String person : people) {
                    Set<String> theirs = isOpen ? KvellMay.opens(c, person, asOf) : KvellMay.asksFor(c, person, asOf);
                    for (String part : parts) {
                        Boolean may = KvellMay.may(c, person, act(what, part), asOf).equals('yes');
                        asked++;
                        if (may) opened++;
                        if (theirs.contains(part) != may || (isOpen && (!who.containsKey(part) || who.get(part).contains(person) != may))) wrong.add(name + ' on ' + asOf + ': ' + person + ', ' + part);
                        theirs.remove(part);
                    }
                    if (!theirs.isEmpty()) wrong.add(name + ' on ' + asOf + ': ' + person + ' also: ' + theirs);
                }
            }
        }
        Assert.isTrue(opened > 20 && asked > opened, 'the table answers yes in this turn: ' + opened + ' of ' + asked);
        Assert.areEqual('', String.join(wrong, '\n').left(20000), wrong.size() + ' differ of ' + asked);
    }

    @IsTest
    static void bothAnswerAsMayDoesTurn0() {
        bothAnswerAsMayDoes(0, 4);
    }

    @IsTest
    static void bothAnswerAsMayDoesTurn1() {
        bothAnswerAsMayDoes(1, 4);
    }

    @IsTest
    static void bothAnswerAsMayDoesTurn2() {
        bothAnswerAsMayDoes(2, 4);
    }

    @IsTest
    static void bothAnswerAsMayDoesTurn3() {
        bothAnswerAsMayDoes(3, 4);
    }

    @IsTest
    static void asksForAnswersAsMayDoesTurn0() {
        answersAsMayDoes('ask', 0, 4);
    }

    @IsTest
    static void asksForAnswersAsMayDoesTurn1() {
        answersAsMayDoes('ask', 1, 4);
    }

    @IsTest
    static void asksForAnswersAsMayDoesTurn2() {
        answersAsMayDoes('ask', 2, 4);
    }

    @IsTest
    static void asksForAnswersAsMayDoesTurn3() {
        answersAsMayDoes('ask', 3, 4);
    }

    // Nothing at all opens nothing, and every part asked about is answered for.
    @IsTest
    static void nothingAtAllIsOpenToNobody() {
        Assert.isTrue(KvellMay.opens(null, null, null).isEmpty(), 'no records');
        Assert.isTrue(KvellMay.opens(center(), null, DAY).isEmpty(), 'nobody');
        Assert.isTrue(KvellMay.opens(center(), 'u3', null).isEmpty(), 'no day');
        Assert.areEqual(new Set<String>{ 'kids', 'toddlers' }, KvellMay.opens(center(), 'u3', DAY), 'the same person on a day');
        Assert.isTrue(KvellMay.asksFor(null, 'u3', DAY).isEmpty() && KvellMay.asksFor(center(), null, DAY).isEmpty() && KvellMay.asksFor(center(), 'u3', null).isEmpty(), 'nor may be asked for');
        Map<String, Set<String>> who = KvellMay.whoOpens(center(), new Set<String>{ 'toddlers', 'gone', null }, DAY);
        Assert.areEqual(3, who.size(), 'each part asked about');
        Assert.areEqual(new Set<String>{ 'u3', 'u4' }, who.get('toddlers'), 'in charge above, and let in');
        Assert.isTrue(who.get('gone').isEmpty() && who.get(null).isEmpty(), 'a part that isn\'t there');
        Assert.isTrue(KvellMay.whoOpens(null, new Set<String>{ 'kids' }, DAY).get('kids').isEmpty(), 'no records');
        Assert.isTrue(KvellMay.whoOpens(center(), new Set<String>{ 'kids' }, 'today').get('kids').isEmpty(), 'no day');
    }

    // Each action answered yes and no from one small center.
    @IsTest
    static void eachActionIsAnswered() {
        Map<String, Object> c = center();
        Assert.areEqual('yes', KvellMay.may(c, 'u3', act('open', 'toddlers'), DAY), 'in charge above');
        Assert.areEqual('no', KvellMay.may(c, 'u3', act('open', 'c'), DAY), 'in charge below only');
        Assert.areEqual('yes', KvellMay.may(c, 'u4', act('open', 'toddlers'), DAY), 'let in');
        Assert.areEqual('no', KvellMay.may(c, 'u4', act('open', 'kids'), DAY), 'let in below only');
        Assert.areEqual('no', KvellMay.may(c, 'u1', act('open', 'kids'), DAY), 'a super admin opens nothing by being one');
        Assert.areEqual('yes', KvellMay.may(c, 'u1', act('name', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u4', act('name', 'kids'), DAY));
        Assert.areEqual('yes', KvellMay.may(c, 'u3', act('ask', 'toddlers'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u1', act('ask', 'toddlers'), DAY), 'Sam is in charge, and Jordan is a super admin too');
        Assert.areEqual('yes', KvellMay.may(c, 'u1', act('ask', 'pool'), DAY), 'nobody is in charge');
        Assert.areEqual('yes', KvellMay.may(c, 'u1', decide('u3', 'riley', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u1', decide('u1', 'riley', 'pool'), DAY), 'their own request, with Jordan there to decide');
        Assert.areEqual('no', KvellMay.may(c, 'u3', decide('u2', 'riley', 'pool'), DAY), 'not a super admin');
        Assert.areEqual('yes', KvellMay.may(c, 'u1', decideSuper('u2', 'sam'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u1', decideSuper('u3', 'riley'), DAY), 'only a super admin asks for one');
        Assert.areEqual('no', KvellMay.may(c, 'u1', decideSuper('u1', 'riley'), DAY), 'their own request, with Jordan there to decide');
        Assert.areEqual('no', KvellMay.may(c, 'u3', decideSuper('u2', 'riley'), DAY), 'not a super admin');
        for (String what : new List<String>{ 'askSuper', 'runAccess', 'erase', 'stepDown' }) {
            Assert.areEqual('yes', KvellMay.may(c, 'u1', new Map<String, Object>{ 'do' => what }, DAY), what);
            Assert.areEqual('no', KvellMay.may(c, 'u3', new Map<String, Object>{ 'do' => what }, DAY), what);
        }
        Assert.areEqual('yes', KvellMay.may(c, 'u1', toUser('remove', 'u3'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u1', toUser('remove', 'nobody'), DAY));
        Assert.areEqual('yes', KvellMay.may(c, 'u1', toUser('stepDown', 'u3'), DAY), 'only ever for themselves, whoever is named');
        Assert.areEqual('no', KvellMay.may(c, 'u3', toUser('stepDown', 'u1'), DAY), 'only ever for themselves, whoever is named');
    }

    // A request is decided only while its asker may still ask for that part.
    @IsTest
    static void aRequestLapsesWithItsAsker() {
        Map<String, Object> c = center();
        Assert.areEqual('yes', KvellMay.may(c, 'u1', decide('u3', 'riley', 'toddlers'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u1', decide('u3', 'riley', 'c'), DAY), 'not in charge of the whole center');
        Assert.areEqual('no', KvellMay.may(c, 'u1', decide('u3', 'riley', null), DAY), 'no part');
        Assert.areEqual('no', KvellMay.may(c, 'u1', decide('u4', 'riley', 'toddlers'), DAY), 'only let in');
        Assert.areEqual('no', KvellMay.may(c, 'u1', decide('nobody', 'riley', 'pool'), DAY));
        Assert.areEqual('yes', KvellMay.may(c, 'u1', decide('u2', 'riley', 'pool'), DAY), 'nobody is in charge');
        Assert.areEqual('no', KvellMay.may(c, 'u1', decide('u2', 'riley', 'kids'), DAY), 'Sam is in charge');
        entry(c, 'positions', 0).put('Holders', new List<Object>());
        Assert.areEqual('no', KvellMay.may(c, 'u1', decide('u3', 'riley', 'toddlers'), DAY), 'no longer in charge');
    }

    // A position with no id, or one held twice, puts nobody in charge.
    @IsTest
    static void aPositionNeedsAnIdOfItsOwn() {
        for (Object id : new List<Object>{ null, '', 7 }) {
            Map<String, Object> c = center();
            entry(c, 'positions', 0).put('Id', id);
            Assert.areEqual('no', KvellMay.may(c, 'u3', act('open', 'kids'), DAY), 'id ' + id);
            Assert.areEqual('yes', KvellMay.may(c, 'u1', act('ask', 'kids'), DAY), 'id ' + id);
        }
        Map<String, Object> twice = center();
        ((List<Object>) twice.get('positions')).add(record('{ "Id": "H1", "Part": "pool" }'));
        Assert.areEqual('yes', KvellMay.may(twice, 'u3', act('open', 'kids'), DAY), 'capitals make another id');
        ((List<Object>) twice.get('positions')).add(record('{ "Id": "h1", "Part": "pool" }'));
        Assert.areEqual('no', KvellMay.may(twice, 'u3', act('open', 'kids'), DAY));
    }

    // ACCESS-59 ACCESS-62: One super admin left: decides for themselves alone, asks anywhere, and can't be removed or step down.
    @IsTest
    static void theOnlySuperAdmin() {
        Map<String, Object> c = center();
        entry(c, 'users', 1).put('Removed', true);
        Assert.areEqual('alone', KvellMay.may(c, 'u1', decide('u1', 'riley', 'kids'), DAY));
        Assert.areEqual('alone', KvellMay.may(c, 'u1', decide('u3', 'dana', 'kids'), DAY));
        Assert.areEqual('yes', KvellMay.may(c, 'u1', decide('u3', 'riley', 'kids'), DAY));
        Assert.areEqual('alone', KvellMay.may(c, 'u1', decideSuper('u1', 'riley'), DAY));
        Assert.areEqual('yes', KvellMay.may(c, 'u1', act('ask', 'toddlers'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u1', toUser('remove', 'u1'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u1', toUser('stepDown', 'u1'), DAY));
        // Two sign-ins of one person are one super admin, whichever is named.
        entry(c, 'users', 1).put('Removed', null);
        entry(c, 'users', 1).put('Person', 'dana');
        Assert.areEqual('alone', KvellMay.may(c, 'u1', decide('u2', 'riley', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u1', toUser('remove', 'u2'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u2', toUser('remove', 'u1'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u1', toUser('stepDown', null), DAY));
        entry(c, 'users', 1).put('Super', false);
        Assert.areEqual('no', KvellMay.may(c, 'u1', toUser('remove', 'u2'), DAY), 'it would remove Dana');
    }

    // An entry in doubt keeps anyone from deciding alone, and is nobody to leave the center to.
    @IsTest
    static void doubtNeverLetsAnyoneDecideAlone() {
        for (String doubt : new List<String>{ '{ "Removed": "true" }', '{ "Removed": 1 }', '{ "Super": "true" }', '{ "Super": 0 }', '{ "Person": 7 }', '{ "Person": null }', '{ "Id": "u4" }', '{ "Id": "" }' }) {
            Map<String, Object> c = center();
            entry(c, 'users', 1).putAll(record(doubt));
            Assert.areEqual('no', KvellMay.may(c, 'u1', decide('u1', 'riley', 'pool'), DAY), doubt);
            Assert.areEqual('no', KvellMay.may(c, 'u1', toUser('stepDown', null), DAY), doubt);
        }
        for (String gone : new List<String>{ '{ "Removed": true }', '{ "Super": false }', '{ "Super": null }' }) {
            Map<String, Object> c = center();
            entry(c, 'users', 1).putAll(record(gone));
            Assert.areEqual('alone', KvellMay.may(c, 'u1', decide('u1', 'riley', 'pool'), DAY), gone);
            Assert.areEqual('no', KvellMay.may(c, 'u1', toUser('stepDown', null), DAY), gone);
        }
    }

    // Capitals and spaces count in ids, in actions and in the records' own names.
    @IsTest
    static void capitalsAndSpacesCount() {
        Map<String, Object> c = center();
        Assert.areEqual('no', KvellMay.may(c, 'U3', act('open', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u3 ', act('open', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u3', act('open', 'Kids'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u3', act('Open', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'u3', new Map<String, Object>{ 'Do' => 'open', 'part' => 'kids' }, DAY));
        // Another person whose id differs only in its capitals is another person.
        Assert.areEqual('yes', KvellMay.may(c, 'u1', decide('u3', 'Dana', 'kids'), DAY));
        entry(c, 'users', 1).put('Person', 'Dana');
        Assert.areEqual('no', KvellMay.may(c, 'u1', decide('u1', 'riley', 'pool'), DAY));
        Assert.areEqual('yes', KvellMay.may(c, 'u1', toUser('stepDown', null), DAY));
        // Two ids that differ only in their capitals are two, and a space is an id.
        ((List<Object>) c.get('users')).add(record('{ "Id": "U3", "Person": "alex" }'));
        ((List<Object>) c.get('parts')).add(record('{ "Id": " ", "Under": "kids" }'));
        Assert.areEqual('yes', KvellMay.may(c, 'u3', act('open', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(c, 'U3', act('open', 'kids'), DAY));
        Assert.areEqual('yes', KvellMay.may(c, 'u3', act('open', ' '), DAY));
    }

    // Nothing at all, in every place, is a no and never an error.
    @IsTest
    static void nothingAtAllIsANo() {
        Assert.areEqual('no', KvellMay.may(null, null, null, null));
        Assert.areEqual('no', KvellMay.may(null, 'u1', act('open', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(new Map<String, Object>(), 'u1', act('open', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(center(), null, act('open', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(center(), '', act('open', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(center(), 'u1', null, DAY));
        Assert.areEqual('no', KvellMay.may(center(), 'u1', new Map<String, Object>(), DAY));
        Assert.areEqual('no', KvellMay.may(center(), 'u1', new Map<String, Object>{ 'do' => 'runAccess' }, null));
        for (String what : new List<String>{ 'open', 'name', 'ask', 'decide', 'decideSuper', 'remove', 'look', '' }) {
            Assert.areEqual('no', KvellMay.may(center(), 'u1', new Map<String, Object>{ 'do' => what }, DAY), what);
        }
    }

    // Values of any other kind, wherever one can be, are read as the contract says and never an error.
    @IsTest
    static void oddKindsOfValuesNeverThrow() {
        List<Object> odd = new List<Object>{ null, 7, 1.5, true, false, '', 'x', Date.newInstance(2026, 12, 1), new List<Object>{ null, 7, 'x' }, new Map<String, Object>{ 'Id' => 7 }, new Kvell_Room__c(Name = 'Maple') };
        Map<String, Object> runAccess = new Map<String, Object>{ 'do' => 'runAccess' };
        for (Object value : odd) {
            String kind = String.valueOf(value);
            for (String name : new List<String>{ 'parts', 'users', 'positions', 'letIns' }) {
                Map<String, Object> instead = center();
                instead.put(name, value);
                Assert.areEqual(name.equals('users') ? 'no' : 'yes', KvellMay.may(instead, 'u1', runAccess, DAY), name + ' ' + kind);
                Assert.areEqual(name.equals('letIns') ? 'yes' : 'no', KvellMay.may(instead, 'u3', act('open', 'kids'), DAY), name + ' ' + kind);
                // An odd entry beside the good ones is skipped.
                Map<String, Object> beside = center();
                ((List<Object>) beside.get(name)).add(value);
                Assert.areEqual('yes', KvellMay.may(beside, 'u3', act('open', 'kids'), DAY), 'in ' + name + ' ' + kind);
            }
            Map<String, Object> c = center();
            entry(c, 'positions', 0).put('Holders', value);
            Assert.areEqual('no', KvellMay.may(c, 'u3', act('open', 'kids'), DAY), 'Holders ' + kind);
            c = center();
            entry(c, 'parts', 1).put('Under', value);
            Assert.areEqual(value == null ? 'yes' : 'no', KvellMay.may(c, 'u3', act('open', 'kids'), DAY), 'Under ' + kind);
            Assert.areEqual('yes', KvellMay.may(c, 'u1', act('name', 'kids'), DAY), 'Under ' + kind);
            c = center();
            entry(c, 'users', 0).put('Removed', value);
            Boolean stays = value == null || (value instanceof Boolean && !((Boolean) value));
            Assert.areEqual(stays ? 'yes' : 'no', KvellMay.may(c, 'u1', runAccess, DAY), 'Removed ' + kind);
            c = center();
            entry(c, 'users', 0).put('Super', value);
            Assert.areEqual(value instanceof Boolean && (Boolean) value ? 'yes' : 'no', KvellMay.may(c, 'u1', runAccess, DAY), 'Super ' + kind);
            for (String key : new List<String>{ 'do', 'part' }) {
                Map<String, Object> asked = act('open', 'kids');
                asked.put(key, value);
                Assert.areEqual('no', KvellMay.may(center(), 'u3', asked, DAY), key + ' ' + kind);
            }
        }
    }

    // A day is real only as "YYYY-MM-DD" and in the calendar.
    @IsTest
    static void onlyRealDates() {
        Map<String, Object> runAccess = new Map<String, Object>{ 'do' => 'runAccess' };
        for (String real : new List<String>{ '2026-01-31', '2026-04-30', '2026-02-28', '2028-02-29', '2000-02-29', '2026-12-31' }) {
            Assert.areEqual('yes', KvellMay.may(center(), 'u1', runAccess, real), real);
        }
        for (String unreal : new List<String>{ '', ' ', 'today', '2026-02-29', '2026-02-30', '2100-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-12-00', '2026-12-32',
            '2026-1-01', '2026-12-1', '20261215', '2026/12/15', '2026-12-15 ', ' 2026-12-15', '2026-12-15T00:00:00Z', '+026-12-15', '12026-12-1' }) {
            Assert.areEqual('no', KvellMay.may(center(), 'u1', runAccess, unreal), unreal);
        }
    }

    // ACCESS-56: First and last days are included; a last day that can't be read is never no last day.
    @IsTest
    static void aLetInRunsFromItsFirstDayToItsLast() {
        Map<String, String> days = new Map<String, String>{ '2026-11-30' => 'no', '2026-12-01' => 'yes', '2026-12-31' => 'yes', '2027-01-01' => 'no' };
        for (String asked : days.keySet()) {
            Assert.areEqual(days.get(asked), KvellMay.may(center(), 'u4', act('open', 'toddlers'), asked), asked);
        }
        Map<String, Object> c = center();
        entry(c, 'letIns', 0).remove('To');
        Assert.areEqual('yes', KvellMay.may(c, 'u4', act('open', 'toddlers'), '2030-01-01'));
        for (Object unreadable : new List<Object>{ '', '2026-12-32', 20261231, false, Date.newInstance(2026, 12, 31) }) {
            entry(c, 'letIns', 0).put('To', unreadable);
            Assert.areEqual('no', KvellMay.may(c, 'u4', act('open', 'toddlers'), DAY), String.valueOf(unreadable));
        }
        entry(c, 'letIns', 0).put('To', null);
        entry(c, 'letIns', 0).put('From', null);
        Assert.areEqual('no', KvellMay.may(c, 'u4', act('open', 'toddlers'), DAY), 'no first day');
    }

    // A chain that comes back to itself, or holds a part twice or not at all, is broken: only its name can be read.
    @IsTest
    static void aBrokenChainOpensNothing() {
        for (String under : new List<String>{ 'kids', 'toddlers', 'gone' }) {
            Map<String, Object> c = center();
            entry(c, 'parts', 1).put('Under', under);
            Assert.areEqual('no', KvellMay.may(c, 'u3', act('open', 'kids'), DAY), under);
            Assert.areEqual('no', KvellMay.may(c, 'u1', act('ask', 'kids'), DAY), under);
            Assert.areEqual('yes', KvellMay.may(c, 'u1', act('name', 'kids'), DAY), under);
        }
        Map<String, Object> twice = center();
        ((List<Object>) twice.get('parts')).add(record('{ "Id": "c" }'));
        Assert.areEqual('no', KvellMay.may(twice, 'u3', act('open', 'kids'), DAY));
        Assert.areEqual('no', KvellMay.may(twice, 'u1', act('name', 'c'), DAY));
        Assert.areEqual('yes', KvellMay.may(twice, 'u1', act('name', 'kids'), DAY));
    }

    // A large center, 100 parts each under the last and 200 users, is answered within Salesforce's limits and left as it was.
    @IsTest
    static void aLargeCenterIsAnswered() {
        List<Object> parts = new List<Object>();
        List<Object> positions = new List<Object>();
        for (Integer i = 0; i < 100; i++) {
            parts.add(new Map<String, Object>{ 'Id' => 'part' + i, 'Under' => i == 0 ? null : 'part' + (i - 1) });
            List<Object> holders = new List<Object>();
            for (Integer h = 0; h < 5; h++) {
                holders.add(new Map<String, Object>{ 'User' => 'u' + (i + h), 'From' => '2026-12-01', 'To' => '2026-12-31' });
            }
            positions.add(new Map<String, Object>{ 'Id' => 'h' + i, 'Part' => 'part' + i, 'Holders' => holders });
        }
        List<Object> users = new List<Object>();
        for (Integer i = 0; i < 200; i++) {
            users.add(new Map<String, Object>{ 'Id' => 'u' + i, 'Person' => 'p' + i, 'Super' => i == 199 });
        }
        Map<String, Object> large = new Map<String, Object>{ 'parts' => parts, 'users' => users, 'positions' => positions };
        String asItWas = JSON.serialize(large);
        Test.startTest();
        Assert.areEqual('yes', KvellMay.may(large, 'u0', act('open', 'part99'), DAY));
        Assert.areEqual('no', KvellMay.may(large, 'u150', act('open', 'part99'), DAY));
        Assert.areEqual('yes', KvellMay.may(large, 'u199', act('ask', 'part99'), DAY));
        Assert.areEqual('alone', KvellMay.may(large, 'u199', decide('u199', 'p3', 'part99'), DAY));
        Assert.areEqual(0, Limits.getQueries(), 'it asks Salesforce nothing');
        Test.stopTest();
        Assert.areEqual(asItWas, JSON.serialize(large));
    }
}
