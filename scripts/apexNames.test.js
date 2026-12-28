/**
 * Apex mistakes the Salesforce dry run catches but GitHub's checks cannot (they do not compile Apex).
 * Both reached a dry run on the same pull request (Dec 2026):
 * - a name that is an Apex reserved word, such as a variable called `where`, so the class will not compile;
 * - a class that extends Exception without ending in "Exception", which Apex refuses.
 * And one found before it did: a parameter or local called `why` in a method that reads the constant WHY. Apex ignores
 * capitals in names, so there both are the local, and the class will not compile, or a test compares a thing with itself.
 * This test reads every class with its comments and strings blanked, so it can run anywhere.
 */
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'salesforce', 'force-app', 'main', 'default', 'classes');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.cls'));

/** Words Apex reserves that people reach for as names (from Salesforce's list of reserved keywords). Order and
 * Group are left out: they are also standard objects, and Apex takes them as names (KvellApi uses `order`). */
const RESERVED = new Set(('select from where having offset limit insert update upsert delete undelete '
    + 'merge new null true false this super return break continue if else for while do try catch finally throw '
    + 'class interface enum extends implements static final abstract virtual override global transient trigger '
    + 'when switch like not and or in into join by asc desc nulls bulk commit rollback savepoint search '
    + 'returning retrieve transaction webservice testmethod instanceof package').split(' '));

/** Comments, string contents and inline SOQL/SOSL replaced by spaces, so line numbers stay true. */
function code(src) {
    return src
        .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
        .replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length))
        .replace(/'(?:\\.|[^'\\\n])*'/g, (m) => "'" + ' '.repeat(m.length - 2) + "'")
        .replace(/\[\s*(?:SELECT|FIND)\b[^\]]*\]/gi, (m) => m.replace(/[^\n]/g, ' '));
}
const lineOf = (text, i) => text.slice(0, i).split('\n').length;

/** `Type name =`, `Type name;`, `Type name,`, `Type name)` or `Type name :`: a declaration called `name`. */
const DECLARED = /\b[A-Za-z_][\w.]*(?:<[^;(){}=]*>)?(?:\[\])?\s+([A-Za-z_]\w*)\s*(?==(?!=)|;|,|\)|:)/g;

/** Each method or other block straight inside a class, from the end of what comes before it: { text, at }. */
function blocks(text) {
    const found = [];
    const open = []; // whether each brace still open is a class's
    let from = 0; // where what is being read began
    for (let i = 0; i < text.length; i++) {
        if (!'{};'.includes(text[i])) continue;
        const inClass = open.length > 0 && open.at(-1);
        if (text[i] === '{') {
            const isClass = (!open.length || inClass) && /\b(class|interface|enum)\s+\w+/i.test(text.slice(from, i));
            open.push(isClass);
            if (isClass) from = i + 1;
        } else {
            if (text[i] === '}') open.pop();
            if (!open.length || !open.at(-1)) continue;
            if (text[i] === '}' && !inClass) found.push({ text: text.slice(from, i + 1), at: from });
            from = i + 1;
        }
    }
    return found;
}

/** Where a method's parameter or local hides a constant of the class that the same method reads by its own name after it (before it, the constant is still meant). */
function hidden(text) {
    const constants = [...text.matchAll(/\bstatic\s+final\s+[\w.]+(?:<[^;(){}=]*>)?(?:\[\])?\s+(\w+)\s*[=;]/gi)].map((m) => m[1]);
    return blocks(text).flatMap(({ text: method, at }) => [...method.matchAll(DECLARED)]
        .filter((m) => !RESERVED.has(m[0].split(/\s+/)[0].toLowerCase()))
        .flatMap((m) => constants
            .filter((c) => c !== m[1] && c.toLowerCase() === m[1].toLowerCase() && new RegExp(`(?<![\\w.])${c}\\b`).test(method.slice(m.index + m[0].length)))
            .map((c) => `line ${lineOf(text, at + m.index + m[0].lastIndexOf(m[1]))}: ${m[1]} hides ${c}`)));
}

describe('Apex names the compiler accepts', () => {
    test.each(files)('%s names nothing with a reserved word', (file) => {
        const text = code(fs.readFileSync(path.join(dir, file), 'utf8'));
        const found = [];
        for (const m of text.matchAll(DECLARED)) {
            const type = m[0].split(/\s+/)[0].toLowerCase();
            if (RESERVED.has(type)) continue; // "return x;" or "new Foo(" is not a declaration
            if (RESERVED.has(m[1].toLowerCase())) found.push(`line ${lineOf(text, m.index)}: ${m[1]}`);
        }
        expect(found).toEqual([]);
    });

    test.each(files)('%s: no parameter or local hides a constant its method reads', (file) => {
        expect(hidden(code(fs.readFileSync(path.join(dir, file), 'utf8')))).toEqual([]);
    });

    test('a hidden constant is found as a parameter, a local or a loop\'s own, and one reached through its class is not hidden', () => {
        const made = (method) => hidden(code(`public class Made {
    private static final Map<String, String> WHY = new Map<String, String>{ 'a' => 'why' };
    private static final List<String> LISTS = new List<String>{ 'a' };
    public class Inner { public String why; }
    private static String other(String why) { return why; }
    ${method}
}`));
        expect(made('static String a(String kind, String why) { return WHY.get(why); }')).toEqual(['line 6: why hides WHY']);
        expect(made('static void b() { Map<String, Object> lists = c(); for (String one : LISTS) { d(one); } }')).toEqual(['line 6: lists hides LISTS']);
        expect(made('static void e() { for (String why : f()) { g(WHY); } }')).toEqual(['line 6: why hides WHY']);
        expect(made('static String h(String why) { return Made.WHY.get(why); }')).toEqual([]);
        expect(made('static void k() { l(WHY); String why = null; }')).toEqual([]);
        expect(made('static String i(String why) { return why; }\n    static Object j() { return WHY; }')).toEqual([]);
    });

    test.each(files)('%s: every class that extends Exception ends in "Exception"', (file) => {
        const text = code(fs.readFileSync(path.join(dir, file), 'utf8'));
        const wrong = [...text.matchAll(/\bclass\s+(\w+)\s+extends\s+Exception\b/gi)]
            .map((m) => m[1]).filter((name) => !/Exception$/i.test(name));
        expect(wrong).toEqual([]);
    });
});
