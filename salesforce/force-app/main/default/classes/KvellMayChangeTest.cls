/**
 * Changes to access in Apex (KvellMayChange) against the table every keeper answers alike
 * (core/door/cases/staticresources/KvellAccessChangeCases.json, here the static resource KvellAccessChangeCases),
 * and what only Apex can get wrong: text compared without its capitals, a missing field taken for a null, kinds of
 * lists and numbers, and records shared between what is given and what is answered. Every name is invented.
 *
 * The table is too large to read whole within Salesforce's limits for one test, so it is read a line at a time (it
 * holds one case a line) and played in ten turns, each with its own limits: turn 0 plays cases 0, 10, 20 and so
 * on, turn 1 cases 1, 11, 21, so a case added to the table is played by one of them whatever its place.
 */
@IsTest
private class KvellMayChangeTest {
    private static final Integer TURNS = 10;
    private static final String DAY = '2026-12-23';
    private static final String AT = '2026-12-23T19:04:00.000Z';

    // ---------- the table ----------

    /** The list after the cases: the way back in, which is no change anyone can ask for. */
    private static final String AFTER_CASES = '    "named": [\n';

    /** Plays every tenth case from this one on: its whole answer, and what it was given left as it was. */
    private static void playTurn(Integer turn) {
        StaticResource file = [SELECT Body FROM StaticResource WHERE Name = 'KvellAccessChangeCases' LIMIT 1];
        String text = file.Body.toString();
        file = null;
        String opening = '\n    "cases": [\n';
        Integer at = text.indexOf(opening);
        Assert.isTrue(at > 0, 'the table has no list of cases where it should be');
        // The centers, with the comma after them taken off and the table closed.
        String head = text.substring(0, at).trim();
        Assert.isTrue(head.endsWith('},'), 'the centers don\'t end where the cases begin');
        Map<String, Object> centers = (Map<String, Object>) record(head.removeEnd(',') + '}').get('centers');
        String centersBefore = JSON.serialize(centers);

        List<String> mine = new List<String>();
        Integer count = 0;
        Integer start = at + opening.length();
        // indexOf, not split: Salesforce limits how much text a regular expression may read.
        while (true) {
            Integer finish = text.indexOf('\n', start);
            Assert.isTrue(finish > start, 'the list of cases never ends');
            String line = text.substring(start, finish).trim();
            start = finish + 1;
            if (line.equals('],')) break;
            if (Math.mod(count, TURNS) == turn) mine.add(line);
            count++;
        }
        Assert.isTrue(text.substring(start).startsWith(AFTER_CASES), 'something other than who is named comes after the cases');
        // Each case says once what it proves, so no line holds two.
        Assert.areEqual(count, text.substring(0, start).countMatches('"proves":'), 'the table doesn\'t hold one case a line');
        Assert.isFalse(mine.isEmpty(), 'the table has no cases for this turn');
        text = null;

        List<String> wrong = new List<String>();
        for (String line : mine) {
            Map<String, Object> c = record(line.removeEnd(','));
            String name = String.valueOf(c.get('name'));
            for (String field : new List<String>{ 'name', 'proves', 'center', 'by', 'change', 'now', 'answer' }) {
                Assert.isTrue(c.containsKey(field), name + ' has no ' + field);
            }
            String centerName = textOrNull(c.get('center'));
            Assert.isTrue(centers.containsKey(centerName), name + ': the table has no center called ' + centerName);
            Map<String, Object> asked = recordOrNull(c.get('change'));
            Map<String, Object> now = recordOrNull(c.get('now'));
            String before = JSON.serialize(new List<Object>{ asked, now });
            Map<String, Object> said = KvellMayChange.change(recordOrNull(centers.get(centerName)), textOrNull(c.get('by')), asked, now);
            if (!same(c.get('answer'), said)) wrong.add(name + ': ' + JSON.serialize(said) + ', not ' + JSON.serialize(c.get('answer')));
            // Emptied, the answer takes nothing with it from what was given, compared here and below.
            emptyOut(said);
            if (!before.equals(JSON.serialize(new List<Object>{ asked, now }))) wrong.add(name + ': what was asked was changed');
        }
        Assert.areEqual('', String.join(wrong, '\n').left(20000), wrong.size() + ' of ' + mine.size() + ' cases in this turn differ');
        Assert.areEqual(centersBefore, JSON.serialize(centers), 'the records given were changed');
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

    // The way back in, whose list comes after the cases: each on records of its own, since nameSuper works on what it is given.
    @IsTest
    static void whoIsNamed() {
        StaticResource file = [SELECT Body FROM StaticResource WHERE Name = 'KvellAccessChangeCases' LIMIT 1];
        String text = file.Body.toString();
        file = null;
        String head = text.substring(0, text.indexOf('\n    "cases": [\n')).trim();
        List<Object> named = (List<Object>) record('{' + text.substring(text.indexOf(AFTER_CASES))).get('named');
        text = null;
        Map<String, Object> centers = (Map<String, Object>) record(head.removeEnd(',') + '}').get('centers');
        head = null;
        Assert.isFalse(named.isEmpty(), 'nobody is named in the table');
        List<String> wrong = new List<String>();
        for (Object one : named) {
            Map<String, Object> c = (Map<String, Object>) one;
            String name = String.valueOf(c.get('name'));
            Assert.isTrue(centers.containsKey((String) c.get('center')), name + ': the table has no center called ' + c.get('center'));
            Map<String, Object> center = record(JSON.serialize(centers.get((String) c.get('center'))));
            Map<String, Object> said = KvellMayChange.nameSuper(center, textOrNull(c.get('user')), recordOrNull(c.get('now')));
            if (!same(c.get('answer'), said)) wrong.add(name + ': ' + JSON.serialize(said) + ', not ' + JSON.serialize(c.get('answer')));
        }
        Assert.areEqual('', String.join(wrong, '\n').left(20000), wrong.size() + ' of ' + named.size() + ' differ');
        logUsed('Who is named, ' + named.size() + ' cases');
    }

    // The comparison itself: were it to say yes to everything, every turn above would pass.
    @IsTest
    static void aWholeAnswerIsCompared() {
        Assert.isTrue(same(record('{ "a": "1", "b": null, "c": [1, true] }'), record('{ "c": [1, true], "b": null, "a": "1" }')), 'fields in any order');
        Map<String, String> different = new Map<String, String>{
            '{ "a": null }' => '{}',
            '{}' => '{ "a": null }',
            '{ "a": null }  ' => '{ "b": null }',
            '{ "a": null } ' => '{ "a": false }',
            '{ "a": "Dana" }' => '{ "a": "dana" }',
            '{ "a": 7 }' => '{ "a": "7" }',
            '{ "a": 1 }' => '{ "a": true }',
            '{ "a": [1, 2] }' => '{ "a": [2, 1] }',
            '{ "a": [1] }' => '{ "a": [1, 1] }',
            '{ "a": [] }' => '{ "a": {} }'
        };
        for (String one : different.keySet()) Assert.isFalse(same(record(one), record(different.get(one))), one + ' and ' + different.get(one));
    }

    // ---------- by hand ----------

    /**
     * Dana (u1, u5) and Jordan (u2) are super admins, Sam (u3) is in charge of Kids, Riley (u4) is let in to the
     * pool. The center has Kids and the pool; the annex is on its own.
     */
    private static Map<String, Object> center() {
        return record('{'
            + '"parts": [{ "Id": "c", "Under": null }, { "Id": "kids", "Under": "c" }, { "Id": "pool", "Under": "c" }, { "Id": "annex", "Under": null }],'
            + '"users": [{ "Id": "u1", "Person": "dana", "Super": true, "Removed": false }, { "Id": "u2", "Person": "jordan", "Super": true, "Removed": false },'
            + ' { "Id": "u3", "Person": "sam", "Super": false, "Removed": false }, { "Id": "u4", "Person": "riley", "Super": false, "Removed": false },'
            + ' { "Id": "u5", "Person": "dana", "Super": false, "Removed": false }],'
            + '"positions": [{ "Id": "h1", "Part": "kids", "Title": "Director", "Holders": [{ "User": "u3", "From": "2026-12-01", "To": null }] }],'
            + '"letIns": [{ "Id": "l1", "User": "u4", "Part": "pool", "From": "2026-12-01", "To": null }]'
            + '}');
    }

    private static Map<String, Object> moment(String id) {
        List<Object> known = new List<Object>();
        for (String user : new List<String>{ 'u1', 'u2', 'u3', 'u4', 'u5', 'u9', 'U9' }) known.add(new Map<String, Object>{ 'Id' => user, 'Name' => 'Made Up' });
        return new Map<String, Object>{ 'day' => DAY, 'at' => AT, 'id' => id, 'known' => known };
    }

    private static Map<String, Object> make(Map<String, Object> center, String asker, String change) {
        return KvellMayChange.change(center, asker, record(change), moment('new1'));
    }

    /** Why it was refused; 'ok' when it wasn't. A refusal says nothing else. */
    private static String why(Map<String, Object> answer) {
        if ((Boolean) answer.get('ok')) return 'ok';
        Assert.areEqual(2, answer.size(), JSON.serialize(answer));
        return (String) answer.get('why');
    }

    private static List<Object> items(Map<String, Object> owner, String name) {
        return (List<Object>) owner.get(name);
    }

    private static Map<String, Object> entry(Map<String, Object> owner, String name, Integer i) {
        return (Map<String, Object>) items(owner, name)[i];
    }

    /** The records after a change that was made. */
    private static Map<String, Object> after(Map<String, Object> answer) {
        Assert.areEqual('ok', why(answer), 'the change was refused');
        return (Map<String, Object>) answer.get('center');
    }

    private static void assertSame(String expected, Object said, String what) {
        Assert.isTrue(same(JSON.deserializeUntyped(expected), said), what + ': ' + JSON.serialize(said) + ', not ' + expected);
    }

    // Someone new is asked for; a yes that says who they are adds them and gives them only that.
    @IsTest
    static void someoneNewIsAskedForAndLetIn() {
        Map<String, Object> asked = after(make(center(), 'u3', '{ "do": "ask", "want": "letIn", "part": "kids", "user": "u9", "sameAs": null, "from": "2026-12-23" }'));
        String request = '"Want": "letIn", "Part": "kids", "User": "u9", "From": "2026-12-23", "AskedBy": "u3", "AskedAt": "' + AT + '"';
        assertSame('[{ "Id": "new1", ' + request + ' }]', asked.get('requests'), 'what is waiting');
        assertSame('[{ "At": "' + AT + '", "By": "u3", "What": "asked", ' + request + ' }]', asked.get('record'), 'what is recorded');
        Assert.areEqual('no', KvellMay.may(asked, 'u9', new Map<String, Object>{ 'do' => 'open', 'part' => 'kids' }, DAY), 'asking gives nothing');

        // Leaving out who they are isn't saying they are new, though Apex reads both as null.
        Map<String, Object> next = moment('new2');
        Map<String, Object> yes = record('{ "do": "decide", "request": "new1", "yes": true }');
        Assert.areEqual('whichPerson', why(KvellMayChange.change(asked, 'u1', yes, next)), 'left out');
        for (Object other : new List<Object>{ '', 'u4', false, 0 }) {
            yes.put('sameAs', other);
            Assert.areEqual('whichPerson', why(KvellMayChange.change(asked, 'u1', yes, next)), 'said ' + other);
        }
        yes.put('sameAs', null);
        Map<String, Object> answer = KvellMayChange.change(asked, 'u1', yes, next);
        Assert.areEqual(4, answer.size(), 'ok, center, alone and warn');
        Assert.areEqual(false, answer.get('alone'), 'Dana neither asked nor gains by it');
        Assert.isTrue(answer.containsKey('warn') && answer.get('warn') == null, 'warn is there, and null');
        Map<String, Object> done = after(answer);
        assertSame('{ "Id": "u9", "Person": "new2", "Super": false, "Removed": false }', entry(done, 'users', 5), 'the new user');
        assertSame('{ "Id": "new2", "User": "u9", "Part": "kids", "From": "2026-12-23", "To": null }', entry(done, 'letIns', 1), 'the let-in');
        assertSame('[]', done.get('requests'), 'nothing is waiting');
        assertSame('{ "At": "' + AT + '", "By": "u1", "What": "approved", ' + request + ', "NewPerson": true }', entry(done, 'record', 1), 'what is recorded');
        Assert.areEqual('yes', KvellMay.may(done, 'u9', new Map<String, Object>{ 'do' => 'open', 'part' => 'kids' }, DAY), 'let in to Kids');
        Assert.areEqual('no', KvellMay.may(done, 'u9', new Map<String, Object>{ 'do' => 'open', 'part' => 'pool' }, DAY), 'and to nothing else');
    }

    // decisions reads the records once for every request, and says of each what a yes to it alone would come to.
    @IsTest
    static void everyRequestIsDecidedAsItWouldBeAlone() {
        Map<String, Object> c = center();
        items(c, 'letIns').add(record('{ "Id": "l2", "User": "u5", "Part": "annex", "From": "2026-12-01" }')); // Dana's other sign-in
        c.put('requests', JSON.deserializeUntyped('['
            + '{ "Id": "r1", "Want": "place", "Part": "pool", "Under": "annex", "AskedBy": "u2" }, { "Id": "r2", "Want": "place", "Part": "annex", "Under": "pool", "AskedBy": "u2" },'
            + '{ "Id": "r3", "Want": "letIn", "Part": "annex", "User": "u4", "From": "2026-12-23", "AskedBy": "u2" }, { "Id": "r4", "Want": "super", "User": "u4", "AskedBy": "u3" }]'));
        List<String> said = KvellMayChange.decisions(c, 'u1', moment('new1'));
        Assert.areEqual(new List<String>{ 'no', 'yes', 'yes', 'no' }, said, 'the first would open the pool to Dana, and Sam is no super admin');
        for (Integer i = 0; i < said.size(); i++) {
            String word = why(make(c, 'u1', '{ "do": "decide", "request": "r' + (i + 1) + '", "yes": true }'));
            Assert.areEqual(said[i] == 'yes' ? 'ok' : 'notAllowed', word, 'request ' + (i + 1));
        }
    }

    // Capitals and spaces count in every id, word and field name.
    @IsTest
    static void capitalsAndSpacesCount() {
        Assert.areEqual('notAUser', why(make(center(), 'U1', '{ "do": "stepDown" }')), 'whoever asks');
        Assert.areEqual('unreadable', why(make(center(), 'u1', '{ "do": "StepDown" }')), 'the change');
        Assert.areEqual('unreadable', why(make(center(), 'u1', '{ "Do": "stepDown" }')), 'a field of the change');
        Assert.areEqual('unreadable', why(make(center(), 'u1', '{ "do": "ask", "want": "Super", "user": "u3" }')), 'what is wanted');
        Assert.areEqual('gone', why(make(center(), 'u1', '{ "do": "end", "position": "H1", "user": "u3" }')), 'a position');
        Assert.areEqual('gone', why(make(center(), 'u1', '{ "do": "end", "position": "h1", "user": "U3" }')), 'a holder');
        Assert.areEqual('gone', why(make(center(), 'u1', '{ "do": "end", "letIn": "l1 " }')), 'a let-in');
        Assert.areEqual('gone', why(make(center(), 'u1', '{ "do": "remove", "user": "U3" }')), 'a user');
        Assert.areEqual('gone', why(make(center(), 'u1', '{ "do": "addPosition", "part": "Kids", "title": "Lead" }')), 'a part');
        // The new id differs from one in use by a capital alone, so it is new.
        Map<String, Object> position = record('{ "do": "addPosition", "part": "kids", "title": "Lead" }');
        Assert.areEqual('ok', why(KvellMayChange.change(center(), 'u1', position, moment('H1'))), 'a new id');
        Assert.areEqual('unreadable', why(KvellMayChange.change(center(), 'u1', position, moment('h1'))), 'an id in use');
        Assert.areEqual('unreadable', why(KvellMayChange.change(center(), 'u1', position, moment('sam'))), 'a person in use');

        // Removing u3, whose person is sam, leaves U3 and Sam, someone else, with all they have.
        Map<String, Object> c = center();
        items(c, 'users').add(record('{ "Id": "U3", "Person": "Sam" }'));
        items(entry(c, 'positions', 0), 'Holders').add(record('{ "User": "U3", "From": "2026-12-01" }'));
        items(c, 'letIns').add(record('{ "Id": "L1", "User": "U3", "Part": "pool", "From": "2026-12-01" }'));
        c.put('requests', new List<Object>{ record('{ "Id": "r1", "Want": "letIn", "Part": "annex", "User": "U3", "From": "2026-12-23", "AskedBy": "U3" }') });
        Map<String, Object> done = after(make(c, 'u1', '{ "do": "remove", "user": "u3" }'));
        assertSame('{ "Id": "U3", "Person": "Sam" }', entry(done, 'users', 5), 'the other user');
        assertSame('[{ "User": "U3", "From": "2026-12-01" }]', entry(done, 'positions', 0).get('Holders'), 'the other holder');
        Assert.areEqual(2, items(done, 'letIns').size(), 'the other let-in');
        Assert.areEqual(1, items(done, 'requests').size(), 'the other request');

        // U9 being a user makes u9 none: they are still someone new, who may be said to be Riley.
        Map<String, Object> besideThem = center();
        items(besideThem, 'users').add(record('{ "Id": "U9", "Person": "kim" }'));
        Assert.areEqual('ok', why(make(besideThem, 'u3', '{ "do": "ask", "want": "letIn", "part": "kids", "user": "u9", "sameAs": "u4", "from": "2026-12-23" }')), 'a new sign-in');

        // A request for u9 is no request for U9, and whose sign-in they are is said back exactly.
        Map<String, Object> asked = after(make(center(), 'u3', '{ "do": "ask", "want": "letIn", "part": "kids", "user": "u9", "sameAs": "u4", "from": "2026-12-23" }'));
        Map<String, Object> next = moment('new2');
        String again = '{ "do": "ask", "want": "letIn", "part": "kids", "user": "$user", "from": "2026-12-23" }';
        Assert.areEqual('already', why(KvellMayChange.change(asked, 'u3', record(again.replace('$user', 'u9')), next)), 'the same request');
        Assert.areEqual('ok', why(KvellMayChange.change(asked, 'u3', record(again.replace('$user', 'U9')), next)), 'another sign-in');
        Assert.areEqual('whichPerson', why(KvellMayChange.change(asked, 'u1', record('{ "do": "decide", "request": "new1", "yes": true, "sameAs": "U4" }'), next)), 'said back with a capital');
        Assert.areEqual('ok', why(KvellMayChange.change(asked, 'u1', record('{ "do": "decide", "request": "new1", "yes": true, "sameAs": "u4" }'), next)), 'said back');
        items(asked, 'users').add(record('{ "Id": "U3", "Person": "Sam" }'));
        Assert.areEqual('gone', why(KvellMayChange.change(asked, 'U3', record('{ "do": "withdraw", "request": "new1" }'), next)), 'someone else withdrawing it');

        // Having it already is having that very one: U4's let-in is not u4's, nor one for Pool one for the pool, nor is being under Annex being under the annex.
        String letIn = '{ "do": "ask", "want": "letIn", "part": "pool", "user": "u4", "from": "2026-12-23" }';
        Assert.areEqual('already', why(make(center(), 'u1', letIn)), 'the same let-in');
        Map<String, Object> letInAnother = center();
        entry(letInAnother, 'letIns', 0).put('User', 'U4');
        Assert.areEqual('ok', why(make(letInAnother, 'u1', letIn)), 'another user\'s let-in');
        Map<String, Object> letInElsewhere = center();
        entry(letInElsewhere, 'letIns', 0).put('Part', 'Pool');
        Assert.areEqual('ok', why(make(letInElsewhere, 'u1', letIn)), 'a let-in for another part');
        Map<String, Object> underAnother = center();
        items(underAnother, 'parts').add(record('{ "Id": "Annex", "Under": null }'));
        entry(underAnother, 'parts', 2).put('Under', 'Annex');
        Assert.areEqual('already', why(make(underAnother, 'u1', '{ "do": "ask", "want": "place", "part": "pool", "under": "Annex" }')), 'the same place');
        Assert.areEqual('ok', why(make(underAnother, 'u1', '{ "do": "ask", "want": "place", "part": "pool", "under": "annex" }')), 'another place');
    }

    // What went is kept as it was: a field it never had is left out, and a null stays.
    @IsTest
    static void aMissingFieldIsNotANull() {
        Map<String, Object> c = center();
        items(entry(c, 'positions', 0), 'Holders').add(record('{ "User": "u3", "From": "2027-02-01" }'));
        items(entry(c, 'positions', 0), 'Holders').add(record('{ "User": "u3", "From": null, "To": null }'));
        Map<String, Object> ended = after(make(c, 'u1', '{ "do": "end", "position": "h1", "user": "u3", "letIn": null }'));
        assertSame('[{ "From": "2026-12-01", "To": null }, { "From": "2027-02-01" }, { "From": null, "To": null }]', entry(ended, 'record', 0).get('Times'), 'the times ended');

        items(c, 'letIns').add(record('{ "User": "u3", "Part": "pool" }'));
        items(c, 'positions').add(record('{ "Part": "pool", "Holders": [{ "User": "u3" }] }'));
        items(c, 'positions').add(record('{ "Id": null, "Part": "pool", "Holders": [{ "User": "u3" }] }'));
        Map<String, Object> removed = entry(after(make(c, 'u1', '{ "do": "remove", "user": "u3" }')), 'record', 0);
        assertSame('[{ "Position": "h1", "User": "u3", "From": "2026-12-01", "To": null }, { "Position": "h1", "User": "u3", "From": "2027-02-01" },'
            + ' { "Position": "h1", "User": "u3", "From": null, "To": null }, { "User": "u3" }, { "Position": null, "User": "u3" }]', removed.get('Holders'), 'the holders that went');
        assertSame('[{ "User": "u3", "Part": "pool" }]', removed.get('LetIns'), 'the let-ins that went');
        Assert.isFalse(removed.containsKey('Requests'), 'a list with nothing in it isn\'t there');

        // A list that was missing or null stays so when nothing goes in it or out of it.
        Map<String, Object> bare = center();
        bare.remove('letIns');
        bare.put('requests', null);
        Map<String, Object> done = after(make(bare, 'u1', '{ "do": "remove", "user": "u3" }'));
        Assert.isFalse(done.containsKey('letIns'), 'a missing list stays missing');
        Assert.isTrue(done.containsKey('requests') && done.get('requests') == null, 'a null list stays null');
    }

    // Nothing at all, in every place, is a refusal and never an error.
    @IsTest
    static void nothingAtAllIsRefused() {
        Map<String, Object> down = record('{ "do": "stepDown" }');
        Assert.areEqual('unreadable', why(KvellMayChange.change(null, null, null, null)), 'nothing at all');
        Assert.areEqual('unreadable', why(KvellMayChange.change(null, 'u1', down, moment('new1'))), 'no records');
        Assert.areEqual('unreadable', why(KvellMayChange.change(center(), 'u1', null, moment('new1'))), 'no change');
        Assert.areEqual('unreadable', why(KvellMayChange.change(center(), 'u1', down, null)), 'no moment');
        Assert.areEqual('notAUser', why(KvellMayChange.change(new Map<String, Object>(), 'u1', down, moment('new1'))), 'records with nothing in them');
        Assert.areEqual('notAUser', why(KvellMayChange.change(center(), null, down, moment('new1'))), 'nobody asking');
        Assert.areEqual('notAUser', why(KvellMayChange.change(center(), '', down, moment('new1'))), 'nobody asking');
        // Text with nothing in it is still text: `at` is kept as given.
        Map<String, Object> moment = moment('new1');
        moment.put('at', '');
        Assert.areEqual('', entry(after(KvellMayChange.change(center(), 'u1', down, moment)), 'record', 0).get('At'), 'at');
    }

    // Values of any other kind, wherever one can be, are never an error, and never let a change through that needed them.
    @IsTest
    static void oddKindsOfValuesNeverThrow() {
        List<Object> odd = new List<Object>{ null, 7, 4294967296L, 1.5, true, '', 'x', Date.newInstance(2026, 12, 23), new List<Object>{ null, 7, 'x' }, new List<String>{ 'x' },
            new Map<String, Object>{ 'Id' => 7 }, new Set<String>{ 'x' }, new Kvell_Room__c(Name = 'Maple') };
        List<String> asks = new List<String>{
            '{ "do": "ask", "want": "letIn", "part": "kids", "user": "u4", "from": "2026-12-23" }',
            '{ "do": "ask", "want": "hold", "position": "h1", "user": "u4", "from": "2026-12-23" }',
            '{ "do": "end", "position": "h1", "user": "u3" }',
            '{ "do": "addPosition", "part": "kids", "title": "Lead" }'
        };
        for (Object value : odd) {
            String kind = String.valueOf(value);
            for (String ask : asks) {
                String asker = ask.contains('"ask"') ? 'u3' : 'u1';
                Assert.areEqual('ok', why(make(center(), asker, ask)), ask);
                for (String field : record(ask).keySet()) {
                    Map<String, Object> change = record(ask);
                    change.put(field, value);
                    // Any text is a title, if there is something in it.
                    if (field.equals('title') && 'x'.equals(textOrNull(value))) continue;
                    Assert.areNotEqual('ok', why(KvellMayChange.change(center(), asker, change, moment('new1'))), field + ' ' + kind + ' in ' + ask);
                }
            }
            for (String field : new List<String>{ 'day', 'at', 'id' }) {
                Map<String, Object> moment = moment('new1');
                moment.put(field, value);
                Boolean isText = value instanceof String;
                Boolean isFine = isText && (field.equals('at') || (field.equals('id') && 'x'.equals(textOrNull(value))));
                Assert.areEqual(isFine ? 'ok' : 'unreadable', why(KvellMayChange.change(center(), 'u1', record('{ "do": "stepDown" }'), moment)), field + ' ' + kind);
            }
            // An odd entry beside the good ones stays in its place, and an odd list is unreadable.
            for (String name : new List<String>{ 'parts', 'users', 'positions', 'letIns', 'requests', 'record' }) {
                Map<String, Object> beside = center();
                beside.put(name, new List<Object>{ value });
                items(beside, name).addAll(center().containsKey(name) ? items(center(), name) : new List<Object>());
                Map<String, Object> done = after(make(beside, 'u1', '{ "do": "remove", "user": "u3" }'));
                Assert.areEqual(String.valueOf(value), String.valueOf(items(done, name)[0]), 'in ' + name + ' ' + kind);
                Map<String, Object> instead = center();
                instead.put(name, value);
                String said = why(make(instead, 'u1', '{ "do": "stepDown" }'));
                Boolean canBeAList = value == null || value instanceof List<Object>;
                Assert.areEqual(!canBeAList ? 'unreadable' : (name.equals('users') ? 'notAUser' : 'ok'), said, name + ' ' + kind);
            }
            Map<String, Object> c = center();
            entry(c, 'positions', 0).put('Holders', value);
            Assert.areEqual('gone', why(make(c, 'u1', '{ "do": "end", "position": "h1", "user": "u3" }')), 'Holders ' + kind);
        }
        logUsed('Odd kinds of values');
    }

    // Records a door made as lists of records, or of text, take in any entry and stay as they were.
    @IsTest
    static void listsMadeForOneKindOfThingAreReadAndAddedTo() {
        Map<String, Object> c = center();
        List<Map<String, Object>> users = new List<Map<String, Object>>();
        for (Object user : items(c, 'users')) users.add((Map<String, Object>) user);
        c.put('users', users);
        c.put('record', new List<String>());
        entry(c, 'positions', 0).put('Holders', new List<Map<String, Object>>());
        c.put('requests', new List<Map<String, Object>>{
            record('{ "Id": "r1", "Want": "hold", "Position": "h1", "User": "u9", "From": "2026-12-23", "AskedBy": "u2", "AskedAt": "earlier" }')
        });
        Map<String, Object> done = after(make(c, 'u1', '{ "do": "decide", "request": "r1", "yes": true, "sameAs": null }'));
        Assert.areEqual(6, items(done, 'users').size(), 'someone was added');
        assertSame('[{ "User": "u9", "From": "2026-12-23", "To": null }]', entry(done, 'positions', 0).get('Holders'), 'the holder');
        Assert.areEqual(1, items(done, 'record').size(), 'it is recorded');
        Assert.areEqual(5, users.size(), 'the list given is as it was');
    }

    // Nothing is shared: changing what is answered never changes what was given, nor the request its own entry in the record.
    @IsTest
    static void whatIsAnsweredSharesNothing() {
        for (String ask : new List<String>{
            '{ "do": "ask", "want": "letIn", "part": "annex", "user": "u4", "from": "2026-12-23" }',
            '{ "do": "decide", "request": "r1", "yes": true, "sameAs": null }',
            '{ "do": "decide", "request": "r1", "yes": false }',
            '{ "do": "end", "position": "h1", "user": "u3" }',
            '{ "do": "end", "letIn": "l1" }',
            '{ "do": "remove", "user": "u3" }',
            '{ "do": "stepDown" }',
            '{ "do": "addPosition", "part": "kids", "title": "Lead" }'
        }) {
            Map<String, Object> c = center();
            c.put('note', record('{ "kept": [{ "a": 1 }] }'));
            c.put('record', new List<Object>{ record('{ "What": "asked", "Times": [{ "From": null }] }') });
            c.put('requests', new List<Object>{ record('{ "Id": "r1", "Want": "letIn", "Part": "annex", "User": "u9", "From": "2026-12-23", "AskedBy": "u2", "AskedAt": "earlier" }') });
            Map<String, Object> change = record(ask);
            Map<String, Object> moment = moment('new1');
            String before = JSON.serialize(new List<Object>{ c, change, moment });
            Map<String, Object> done = after(KvellMayChange.change(c, 'u1', change, moment));
            Assert.areEqual(before, JSON.serialize(new List<Object>{ c, change, moment }), 'made: ' + ask);
            assertSame('{ "kept": [{ "a": 1 }] }', done.get('note'), 'what the page doesn\'t name is kept');
            assertSame('{ "What": "asked", "Times": [{ "From": null }] }', entry(done, 'record', 0), 'what was recorded is kept');
            emptyOut(done);
            Assert.areEqual(before, JSON.serialize(new List<Object>{ c, change, moment }), 'emptied: ' + ask);
        }
        Map<String, Object> asked = after(make(center(), 'u3', '{ "do": "ask", "want": "letIn", "part": "kids", "user": "u4", "from": "2026-12-23" }'));
        entry(asked, 'requests', 0).put('Part', 'pool');
        Assert.areEqual('kids', entry(asked, 'record', 0).get('Part'), 'the record is its own');
    }

    // A title is counted in UTF-16 units, and only spaces, tabs and line breaks are nothing.
    @IsTest
    static void aTitleIsCountedAndReadAsJavaScriptDoes() {
        String tent = (String) record('{ "a": "\\ud83c\\udfd5" }').get('a');
        // Half a character: a door refuses it before this is asked, and here it is text like any other.
        String half = (String) record('{ "a": "\\ud83c" }').get('a');
        String wide = (String) record('{ "a": "\\u00a0" }').get('a');
        String tall = (String) record('{ "a": "\\u000b" }').get('a');
        for (String title : new List<String>{ 'Lead', ' Lead ', 'x'.repeat(80), tent.repeat(40), half, half + 'x', wide, tall, ' ' + tall + '\n' }) {
            Map<String, Object> done = after(KvellMayChange.change(center(), 'u1', new Map<String, Object>{ 'do' => 'addPosition', 'part' => 'kids', 'title' => title }, moment('new1')));
            Assert.isTrue(title.equals((String) entry(done, 'positions', 1).get('Title')), 'kept as given, ' + title.length() + ' long');
            Assert.isTrue(title.equals((String) entry(done, 'record', 0).get('Title')), 'recorded as given, ' + title.length() + ' long');
        }
        for (String title : new List<String>{ '', ' ', ' \t\r\n', 'x'.repeat(81), ' '.repeat(80) + 'x', tent.repeat(40) + 'x', '\n'.repeat(81) }) {
            Map<String, Object> change = new Map<String, Object>{ 'do' => 'addPosition', 'part' => 'kids', 'title' => title };
            Assert.areEqual('unreadable', why(KvellMayChange.change(center(), 'u1', change, moment('new1'))), title.length() + ' long');
        }
    }

    // Dates that aren't real never get in, whatever Apex would make of them.
    @IsTest
    static void onlyRealDates() {
        for (String unreal : new List<String>{ '', '2027-02-29', '2026-12-32', '2026-12-23 ', '2026-12-23T00:00:00Z', '12/23/2026' }) {
            Map<String, Object> change = record('{ "do": "ask", "want": "letIn", "part": "kids", "user": "u4", "from": "2026-12-23" }');
            change.put('to', unreal);
            Assert.areEqual('badDates', why(KvellMayChange.change(center(), 'u3', change, moment('new1'))), 'to ' + unreal);
            change.remove('to');
            change.put('from', unreal);
            Assert.areEqual('badDates', why(KvellMayChange.change(center(), 'u3', change, moment('new1'))), 'from ' + unreal);
        }
    }

    // One super admin left is warned of; the last one can't go; and they decide for themselves alone, which is marked.
    @IsTest
    static void theLastSuperAdmin() {
        Map<String, Object> answer = make(center(), 'u2', '{ "do": "remove", "user": "u5" }');
        Assert.areEqual('oneSuperAdmin', answer.get('warn'), 'Dana is gone, by whichever sign-in');
        Map<String, Object> c = after(answer);
        for (Integer i : new List<Integer>{ 0, 4 }) {
            Assert.areEqual(true, entry(c, 'users', i).get('Removed'), 'sign-in ' + i);
            Assert.areEqual(false, entry(c, 'users', i).get('Super'), 'sign-in ' + i);
        }
        Map<String, Object> next = moment('new2');
        Assert.areEqual('lastSuperAdmin', why(KvellMayChange.change(c, 'u2', record('{ "do": "stepDown" }'), next)), 'stepping down');
        Assert.areEqual('lastSuperAdmin', why(KvellMayChange.change(c, 'u2', record('{ "do": "remove", "user": "u2" }'), next)), 'removing themselves');
        Assert.areEqual('notAllowed', why(KvellMayChange.change(c, 'u3', record('{ "do": "remove", "user": "u2" }'), next)), 'not a super admin');
        Map<String, Object> asked = after(KvellMayChange.change(c, 'u2', record('{ "do": "ask", "want": "super", "user": "u1" }'), next));
        Map<String, Object> own = after(KvellMayChange.change(asked, 'u2', record('{ "do": "ask", "want": "letIn", "part": "annex", "user": "u2", "from": "2026-12-23" }'), moment('new3')));
        Map<String, Object> decided = KvellMayChange.change(own, 'u2', record('{ "do": "decide", "request": "new2", "yes": true }'), moment('new4'));
        Assert.areEqual(true, decided.get('alone'), 'their own request');
        Map<String, Object> done = after(decided);
        Assert.areEqual(true, entry(done, 'users', 0).get('Super'), 'Dana is a super admin again');
        Assert.areEqual(false, entry(done, 'users', 0).get('Removed'), 'and back');
        Assert.areEqual(true, entry(done, 'users', 4).get('Removed'), 'by that sign-in only');
        Map<String, Object> said = entry(done, 'record', items(done, 'record').size() - 1);
        Assert.isTrue((Boolean) said.get('Alone') && (Boolean) said.get('Back') && !said.containsKey('NewPerson'), JSON.serialize(said));
        // With Dana back, Jordan's own request is Dana's to decide.
        String yes = '{ "do": "decide", "request": "new3", "yes": true }';
        Assert.areEqual('notAllowed', why(KvellMayChange.change(done, 'u2', record(yes), moment('new5'))), 'their own, with Dana there');
        Assert.areEqual(false, KvellMayChange.change(done, 'u1', record(yes), moment('new5')).get('alone'), 'Dana decides');
    }

    // A large center, 100 parts each under the last and 200 users, is changed within Salesforce's limits and asks it nothing.
    @IsTest
    static void aLargeCenterIsChanged() {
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
            users.add(new Map<String, Object>{ 'Id' => 'u' + i, 'Person' => 'p' + i, 'Super' => i >= 198 });
        }
        Map<String, Object> large = new Map<String, Object>{ 'parts' => parts, 'users' => users, 'positions' => positions };
        Test.startTest();
        Map<String, Object> answer = make(large, 'u199', '{ "do": "remove", "user": "u50" }');
        Assert.areEqual(5, items(entry(after(answer), 'record', 0), 'Holders').size(), 'every place they held');
        Assert.areEqual(0, Limits.getQueries(), 'it asks Salesforce nothing');
        Test.stopTest();
    }
}
