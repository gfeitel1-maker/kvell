/**
 * Apex mistakes the Salesforce dry run catches but GitHub's checks cannot (they do not compile Apex).
 * Both reached a dry run on the same pull request (Dec 2026):
 * - a name that is an Apex reserved word, such as a variable called `where`, so the class will not compile;
 * - a class that extends Exception without ending in "Exception", which Apex refuses.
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

    test.each(files)('%s: every class that extends Exception ends in "Exception"', (file) => {
        const text = code(fs.readFileSync(path.join(dir, file), 'utf8'));
        const wrong = [...text.matchAll(/\bclass\s+(\w+)\s+extends\s+Exception\b/gi)]
            .map((m) => m[1]).filter((name) => !/Exception$/i.test(name));
        expect(wrong).toEqual([]);
    });
});
