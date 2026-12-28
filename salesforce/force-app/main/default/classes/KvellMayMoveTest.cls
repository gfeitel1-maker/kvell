/**
 * A center's move to People and access in Apex (KvellMayMove) against the table every keeper answers alike
 * (core/door/cases/staticresources/KvellAccessMoveCases.json, here the static resource KvellAccessMoveCases), and
 * what only Apex can get wrong: text compared without its capitals, a missing field taken for a null, kinds of lists
 * and values, and Salesforce's limits for a large center. Every name is invented.
 *
 * The table is read a line at a time and played in ten turns, each with its own limits, as KvellMayChangeTest plays its own.
 */
@IsTest
private class KvellMayMoveTest {
    private static final Integer TURNS = 10;

    // ---------- the table ----------

    /** Plays every tenth case from this one on: its whole answer, and what it was given left as it was. */
    private static void playTurn(Integer turn) {
        StaticResource file = [SELECT Body FROM StaticResource WHERE Name = 'KvellAccessMoveCases' LIMIT 1];
        String text = file.Body.toString();
        file = null;
        String opening = '\n    "cases": [\n';
        Integer at = text.indexOf(opening);
        Assert.isTrue(at > 0, 'the table has no list of cases where it should be');
        // The facts, with the comma after them taken off and the table closed.
        String head = text.substring(0, at).trim();
        Assert.isTrue(head.endsWith('},'), 'the facts don\'t end where the cases begin');
        Map<String, Object> allFacts = (Map<String, Object>) record(head.removeEnd(',') + '}').get('facts');
        String factsBefore = JSON.serialize(allFacts);

        List<String> mine = new List<String>();
        Integer count = 0;
        Integer start = at + opening.length();
        // indexOf, not split: Salesforce limits how much text a regular expression may read.
        while (true) {
            Integer finish = text.indexOf('\n', start);
            Assert.isTrue(finish > start, 'the list of cases never ends');
            String line = text.substring(start, finish).trim();
            start = finish + 1;
            if (line.equals(']')) break;
            if (Math.mod(count, TURNS) == turn) mine.add(line);
            count++;
        }
        Assert.areEqual('}', text.substring(start).trim(), 'something comes after the cases');
        // Each case says once what it proves, so no line holds two.
        Assert.areEqual(count, text.countMatches('"proves":'), 'the table doesn\'t hold one case a line');
        Assert.isFalse(mine.isEmpty(), 'the table has no cases for this turn');
        text = null;

        List<String> wrong = new List<String>();
        for (String line : mine) {
            Map<String, Object> c = record(line.removeEnd(','));
            String name = String.valueOf(c.get('name'));
            for (String field : new List<String>{ 'name', 'proves', 'facts', 'answers', 'now', 'answer' }) {
                Assert.isTrue(c.containsKey(field), name + ' has no ' + field);
            }
            String factsName = textOrNull(c.get('facts'));
            Assert.isTrue(allFacts.containsKey(factsName), name + ': the table has no facts called ' + factsName);
            Map<String, Object> answers = recordOrNull(c.get('answers'));
            Map<String, Object> now = recordOrNull(c.get('now'));
            String before = JSON.serialize(new List<Object>{ answers, now });
            Map<String, Object> said = KvellMayMove.move(recordOrNull(allFacts.get(factsName)), answers, now);
            if (!same(c.get('answer'), said)) wrong.add(name + ': ' + JSON.serialize(said).left(2000) + ', not ' + JSON.serialize(c.get('answer')).left(2000));
            // Emptied, the answer takes nothing with it from what was given, compared here and below.
            emptyOut(said);
            if (!before.equals(JSON.serialize(new List<Object>{ answers, now }))) wrong.add(name + ': the answers given were changed');
        }
        Assert.areEqual('', String.join(wrong, '\n').left(20000), wrong.size() + ' of ' + mine.size() + ' cases in this turn differ');
        Assert.areEqual(factsBefore, JSON.serialize(allFacts), 'the facts given were changed');
        logUsed('Turn ' + turn + ', ' + mine.size() + ' cases of ' + count);
    }

    /** Writes to the log how much of Salesforce's limits a heavy test has used. */
    private static void logUsed(String what) {
        String used = 'heap ' + Limits.getHeapSize() + ' of ' + Limits.getLimitHeapSize() + ', CPU ' + Limits.getCpuTime() + ' of ' + Limits.getLimitCpuTime();
        System.debug(LoggingLevel.INFO, what + ': ' + used);
    }

    /** The same value: a record's fields in any order, a list's items in theirs. A missing field isn't null, and capitals count. */
    private static Boolean same(Object a, Object b) {
        if (a == null || b == null) return a == null && b == null;
        if (a instanceof List<Object>) {
            if (!(b instanceof List<Object>)) return false;
            List<Object> these = (List<Object>) a;
            List<Object> those = (List<Object>) b;
            if (these.size() != those.size()) return false;
            for (Integer i = 0; i < these.size(); i++) {
                if (!same(these[i], those[i])) return false;
            }
            return true;
        }
        if (a instanceof Map<String, Object>) {
            if (!(b instanceof Map<String, Object>)) return false;
            Map<String, Object> these = (Map<String, Object>) a;
            Map<String, Object> those = (Map<String, Object>) b;
            if (these.size() != those.size()) return false;
            for (String field : these.keySet()) {
                if (!those.containsKey(field) || !same(these.get(field), those.get(field))) return false;
            }
            return true;
        }
        if (a instanceof String || b instanceof String) return a instanceof String && b instanceof String && ((String) a).equals((String) b);
        // Written out, a number is never a true or a false, and 7 is never "7".
        return JSON.serialize(a).equals(JSON.serialize(b));
    }

    /** Takes everything out of every record and list in it. */
    private static void emptyOut(Object value) {
        if (value instanceof List<Object>) {
            for (Object item : (List<Object>) value) emptyOut(item);
            ((List<Object>) value).clear();
        } else if (value instanceof Map<String, Object>) {
            for (Object item : ((Map<String, Object>) value).values()) emptyOut(item);
            ((Map<String, Object>) value).clear();
        }
    }

    private static Map<String, Object> record(String text) {
        return (Map<String, Object>) JSON.deserializeUntyped(text);
    }

    /** What the table gives as a record, or null: Apex can't be handed anything else there, and a null is as unreadable. */
    private static Map<String, Object> recordOrNull(Object value) {
        return value instanceof Map<String, Object> ? (Map<String, Object>) value : null;
    }

    private static String textOrNull(Object value) {
        return value instanceof String ? (String) value : null;
    }

    @IsTest
    static void theTableTurn0() {
        playTurn(0);
    }

    @IsTest
    static void theTableTurn1() {
        playTurn(1);
    }

    @IsTest
    static void theTableTurn2() {
        playTurn(2);
    }

    @IsTest
    static void theTableTurn3() {
        playTurn(3);
    }

    @IsTest
    static void theTableTurn4() {
        playTurn(4);
    }

    @IsTest
    static void theTableTurn5() {
        playTurn(5);
    }

    @IsTest
    static void theTableTurn6() {
        playTurn(6);
    }

    @IsTest
    static void theTableTurn7() {
        playTurn(7);
    }

    @IsTest
    static void theTableTurn8() {
        playTurn(8);
    }

    @IsTest
    static void theTableTurn9() {
        playTurn(9);
    }

    // The comparison itself: were it to say yes to everything, every turn above would pass.
    @IsTest
    static void aWholeAnswerIsCompared() {
        Object answer = JSON.deserializeUntyped('{ "Stop": null, "Ask": [{ "What": "one" }, { "What": "name" }] }');
        Assert.isTrue(same(answer, JSON.deserializeUntyped('{ "Ask": [{ "What": "one" }, { "What": "name" }], "Stop": null }')), 'fields in any order');
        for (String other : new List<String>{
            '{ "Ask": [{ "What": "one" }, { "What": "name" }] }', '{ "Stop": null, "Ask": [{ "What": "name" }, { "What": "one" }] }', '{ "Stop": null, "Ask": [{ "What": "one" }] }',
            '{ "Stop": null, "Ask": [{ "What": "One" }, { "What": "name" }] }', '{ "Stop": "null", "Ask": [{ "What": "one" }, { "What": "name" }] }'
        }) {
            Assert.isFalse(same(answer, JSON.deserializeUntyped(other)), other);
        }
    }

    // ---------- by hand ----------

    /** Oak, which Dana opens by the old permission and Lee because it is open to every admin; Pine, which Dana opens and Kim owns. */
    private static Map<String, Object> facts() {
        return record('{ "Locations": [{ "Id": "oak", "Name": "Oak", "Zone": "America/New_York" }, { "Id": "pine", "Name": "Pine", "Zone": "America/New_York" }],'
            + ' "People": [' + person('dana', 'Dana Example', true) + ', ' + person('kim', 'Kim Sample', false) + ', ' + person('lee', 'Lee Example', false) + '],'
            + ' "Opens": [{ "User": "dana", "Location": "oak", "How": ["old"] }, { "User": "lee", "Location": "oak", "How": ["everyone"] },'
            + ' { "User": "dana", "Location": "pine", "How": ["old"] }, { "User": "kim", "Location": "pine", "How": ["owns"] }], "Unusable": [], "Shares": [] }');
    }

    private static String person(String id, String name, Boolean old) {
        return '{ "Id": "' + id + '", "Name": "' + name + '", "Email": null, "Uses": "yes", "Through": [], "Old": ' + old + ', "Mail": false, "Runner": false, "CameIn": true, "Changed": null }';
    }

    private static Map<String, Object> answers() {
        return record('{ "Supers": [{ "User": "dana", "Yes": true }], "One": true, "Name": "Maple Street" }');
    }

    private static Map<String, Object> moment() {
        return record('{ "day": "2027-03-02", "at": "2027-03-02T14:00:00.000Z", "id": "n", "by": "dana", "account": "salesforce" }');
    }

    private static List<Object> items(Map<String, Object> holding, String name) {
        return (List<Object>) holding.get(name);
    }

    private static Map<String, Object> entry(Map<String, Object> holding, String name, Integer i) {
        return (Map<String, Object>) items(holding, name)[i];
    }

    private static void assertMoves(Map<String, Object> answer, String what) {
        Assert.areEqual(null, answer.get('Stop'), what + ': ' + JSON.serialize(answer).left(2000));
        Assert.isTrue(items(answer, 'Ask').isEmpty(), what + ': ' + JSON.serialize(answer.get('Ask')));
    }

    private static Boolean isUnreadable(Map<String, Object> answer) {
        return same(new Map<String, Object>{ 'Stop' => 'unreadable' }, answer);
    }

    // Two ids alike but for their capitals are two people and two locations, and a word in other capitals is another word.
    @IsTest
    static void capitalsCount() {
        Map<String, Object> given = facts();
        items(given, 'Locations').add(record('{ "Id": "OAK", "Name": "Oak too", "Zone": "America/New_York" }'));
        items(given, 'People').add(record(person('LEE', 'Max Sample', false)));
        items(given, 'Opens').add(record('{ "User": "LEE", "Location": "OAK", "How": ["chosen"] }'));
        items(given, 'Opens').add(record('{ "User": "dana", "Location": "OAK", "How": ["old"] }'));
        Map<String, Object> answer = KvellMayMove.move(given, answers(), moment());
        assertMoves(answer, 'capitals in ids');
        Assert.areEqual(6, items(answer, 'Opens').size(), 'nobody opens another\'s');
        Map<String, Object> last = entry(answer, 'Opens', 5);
        Assert.isTrue('LEE'.equals((String) last.get('User')) && 'OAK'.equals((String) last.get('Location')) && 'letIn'.equals((String) last.get('After')), JSON.serialize(last));

        for (String how : new List<String>{ 'Old', 'OWNS', 'Look' }) {
            given = facts();
            entry(given, 'Opens', 0).put('How', new List<Object>{ how });
            Assert.isTrue(isUnreadable(KvellMayMove.move(given, answers(), moment())), how);
        }
        given = facts();
        entry(given, 'People', 1).put('Uses', 'Yes');
        Assert.isTrue(isUnreadable(KvellMayMove.move(given, answers(), moment())), 'Uses');
        Map<String, Object> now = moment();
        now.put('account', 'Salesforce');
        Assert.isTrue(isUnreadable(KvellMayMove.move(facts(), answers(), now)), 'account');
    }

    // Nothing at all, in every place, is unreadable and never an error.
    @IsTest
    static void nothingAtAllIsUnreadable() {
        Assert.isTrue(isUnreadable(KvellMayMove.move(null, null, null)), 'nothing at all');
        Assert.isTrue(isUnreadable(KvellMayMove.move(null, answers(), moment())), 'no facts');
        Assert.isTrue(isUnreadable(KvellMayMove.move(facts(), null, moment())), 'no answers');
        Assert.isTrue(isUnreadable(KvellMayMove.move(facts(), answers(), null)), 'no moment');
        Assert.isTrue(isUnreadable(KvellMayMove.move(new Map<String, Object>(), answers(), moment())), 'facts with nothing in them');
        Assert.isTrue(isUnreadable(KvellMayMove.move(facts(), answers(), new Map<String, Object>())), 'a moment with nothing in it');
        // Answers with nothing in them are a draft just begun.
        Map<String, Object> begun = KvellMayMove.move(facts(), new Map<String, Object>(), moment());
        Assert.isTrue(same(JSON.deserializeUntyped('[{ "What": "super", "User": "dana" }, { "What": "name" }]'), begun.get('Ask')), JSON.serialize(begun.get('Ask')));
    }

    // Values of any other kind, wherever one can be, are never an error, and never read as something else.
    @IsTest
    static void oddKindsOfValuesNeverThrow() {
        List<Object> odd = new List<Object>{ 7, 1.5, Date.newInstance(2027, 3, 2), new Set<String>{ 'x' }, new Kvell_Room__c(Name = 'Maple') };
        for (Object value : odd) {
            String kind = String.valueOf(value);
            for (String name : new List<String>{ 'Locations', 'People', 'Opens', 'Unusable', 'Shares' }) {
                Map<String, Object> given = facts();
                given.put(name, value);
                Assert.isTrue(isUnreadable(KvellMayMove.move(given, answers(), moment())), name + ' ' + kind);
                given = facts();
                items(given, name).add(value);
                Assert.isTrue(isUnreadable(KvellMayMove.move(given, answers(), moment())), 'in ' + name + ' ' + kind);
            }
            for (String field : new List<String>{ 'Id', 'Name', 'Email', 'Uses', 'Through', 'Old', 'Mail', 'Runner', 'CameIn', 'Changed' }) {
                Map<String, Object> given = facts();
                entry(given, 'People', 1).put(field, value);
                Assert.isTrue(isUnreadable(KvellMayMove.move(given, answers(), moment())), 'a person\'s ' + field + ' ' + kind);
            }
            for (String field : new List<String>{ 'Keep', 'Places', 'Supers', 'One', 'Same', 'Gains', 'Zone', 'Name', 'Titles' }) {
                Map<String, Object> said = answers();
                said.put(field, value);
                Assert.isTrue(isUnreadable(KvellMayMove.move(facts(), said, moment())), 'the answer ' + field + ' ' + kind);
            }
            for (String field : new List<String>{ 'day', 'at', 'id', 'by', 'account' }) {
                Map<String, Object> now = moment();
                now.put(field, value);
                Assert.isTrue(isUnreadable(KvellMayMove.move(facts(), answers(), now)), field + ' ' + kind);
            }
        }
    }

    // Facts a door made as lists of records, or of text, are read as any others.
    @IsTest
    static void listsMadeForOneKindOfThingAreRead() {
        Map<String, Object> given = facts();
        List<Map<String, Object>> opens = new List<Map<String, Object>>();
        for (Object open : items(given, 'Opens')) opens.add((Map<String, Object>) open);
        opens[1].put('How', new List<String>{ 'everyone', 'chosen' });
        given.put('Opens', opens);
        entry(given, 'People', 0).put('Through', new List<String>());
        given.put('Unusable', new List<Map<String, Object>>());
        Map<String, Object> answer = KvellMayMove.move(given, answers(), moment());
        assertMoves(answer, 'lists of one kind');
        Assert.isTrue(same(new List<Object>{ 'everyone', 'chosen' }, entry(answer, 'Opens', 1).get('Today')), JSON.serialize(entry(answer, 'Opens', 1)));
    }

    // Marks a name may hold that mean something to a regular expression are only marks.
    @IsTest
    static void aNameIsLookedForAsItIsWritten() {
        Map<String, Object> given = facts();
        entry(given, 'People', 1).put('Name', 'Kim (K.) O\'Sample \\E.*');
        Map<String, Boolean> titles = new Map<String, Boolean>{ 'Lead, kim (k.)  O\u2019SAMPLE \\e.*' => true, 'Kim (KX) O\'Sample \\E.*' => false, 'Kim' => false };
        for (String title : titles.keySet()) {
            Map<String, Object> said = answers();
            said.put('Titles', new List<Object>{ new Map<String, Object>{ 'Location' => 'oak', 'Title' => title } });
            Map<String, Object> answer = KvellMayMove.move(given, said, moment());
            Assert.areEqual(titles.get(title) ? 1 : 0, items(answer, 'Ask').size(), title + ': ' + JSON.serialize(answer.get('Ask')));
        }
    }

    /**
     * 60 locations and 300 people with a name each, twenty of them in charge of each location, and two who hold the old permission: a large
     * center's whole move, with a title typed for every location. What it uses is in the log.
     */
    @IsTest
    static void aLargeCenterIsMoved() {
        List<Object> locations = new List<Object>();
        List<Object> people = new List<Object>();
        List<Object> opens = new List<Object>();
        List<Object> titles = new List<Object>();
        for (Integer p = 0; p < 300; p++) {
            people.add(new Map<String, Object>{
                'Id' => 'person' + p, 'Name' => 'Person Number' + p, 'Email' => 'person' + p + '@example.com', 'Uses' => 'yes', 'Through' => new List<Object>(),
                'Old' => p < 2, 'Mail' => false, 'Runner' => false, 'CameIn' => true, 'Changed' => null
            });
        }
        for (Integer i = 0; i < 60; i++) {
            locations.add(new Map<String, Object>{ 'Id' => 'location' + i, 'Name' => 'Location ' + i, 'Zone' => 'America/New_York' });
            titles.add(new Map<String, Object>{ 'Location' => 'location' + i, 'Title' => 'Lead of location ' + i });
            for (Integer p = 0; p < 2; p++) opens.add(new Map<String, Object>{ 'User' => 'person' + p, 'Location' => 'location' + i, 'How' => new List<Object>{ 'old' } });
            for (Integer h = 0; h < 20; h++) {
                Integer p = 2 + Math.mod(i * 5 + h, 298);
                opens.add(new Map<String, Object>{ 'User' => 'person' + p, 'Location' => 'location' + i, 'How' => new List<Object>{ h < 15 ? 'owns' : 'chosen' } });
            }
        }
        Map<String, Object> given = new Map<String, Object>{ 'Locations' => locations, 'People' => people, 'Opens' => opens, 'Unusable' => new List<Object>(), 'Shares' => new List<Object>() };
        Map<String, Object> said = record('{ "Supers": [{ "User": "person0", "Yes": true }, { "User": "person1", "Yes": true }], "Name": "Maple Street" }');
        said.put('Titles', titles);
        Test.startTest();
        Map<String, Object> answer = KvellMayMove.move(given, said, moment());
        logUsed('60 locations, 300 people, ' + opens.size() + ' openings');
        Assert.areEqual(0, Limits.getQueries(), 'it asks Salesforce nothing');
        Test.stopTest();
        assertMoves(answer, 'a large center');
        Assert.areEqual(60 * 22, items(answer, 'Opens').size(), 'everyone who opens a location, and nobody else');
        for (Object made : items(answer, 'Entries')) Assert.isTrue(JSON.serialize(made).length() < 131072, 'an entry is too long to keep');
    }
}
