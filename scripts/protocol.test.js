/**
 * Kvell's protocol (docs/protocol/README.md): every statement in force is named by a test, and
 * every ID a test names is a statement in force. Jest tests name IDs in their own or their
 * describe's title; Apex tests in a comment directly above @IsTest.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const PROTOCOL_DOCS = ['docs/protocol/access.md', 'docs/protocol/actions.md', 'docs/protocol/screens.md', 'docs/protocol/records.md'];
const ID = /\b(?:ACCESS|ACT|SHOW|DATA)-\d+\b|(?<![\w-])R\d+a?(?![\w-])/g;

/** Every statement: { id, text, status, doc }. COVER's are the rules page's R rows (built = in force). */
function statements() {
    const out = [];
    for (const doc of PROTOCOL_DOCS) {
        for (const m of read(doc).matchAll(/^\| ([A-Z]+-\d+) \| (.+) \| ([a-z ]+) \|$/gm)) {
            out.push({ id: m[1], text: m[2], status: m[3], doc });
        }
    }
    for (const m of read('docs/rules.md').matchAll(/^\| (R\d+a?) \| (.+) \| (built|later[^|]*) \|$/gm)) {
        out.push({ id: m[1], text: m[2], status: m[3] === 'built' ? 'in force' : 'planned', doc: 'docs/rules.md' });
    }
    return out;
}

function filesUnder(dir, keep) {
    const found = [];
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = path.join(dir, entry.name);
        if (entry.isDirectory()) found.push(...filesUnder(rel, keep));
        else if (keep(rel)) found.push(rel);
    }
    return found;
}

/** The titles of every Jest test and describe: a quoted string straight after test(, it(, describe( or test.each(...)(. */
function jestTitles(source) {
    const titles = [];
    const pattern = /(?:\b(?:test|it|describe)|\))\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
    for (const m of source.matchAll(pattern)) titles.push(m[2]);
    return titles;
}

/** The IDs in the comment lines directly above each @IsTest method in an Apex test class. */
function apexCitations(source) {
    const lines = source.split('\n');
    const cited = [];
    lines.forEach((line, i) => {
        if (!/^\s*@IsTest\s*$/i.test(line) || /\bclass\b/.test(lines[i + 1] ?? '')) return;
        for (let j = i - 1; j >= 0 && /^\s*\/\//.test(lines[j]); j--) cited.push(...(lines[j].match(ID) ?? []));
    });
    return cited;
}

/** id -> the tests that name it, as "file: title". */
function citations() {
    const byId = new Map();
    const add = (id, where) => byId.set(id, [...(byId.get(id) ?? []), where]);
    const jestFiles = filesUnder('force-app', (f) => /__tests__\/.*\.test\.js$/.test(f)).concat(filesUnder('scripts', (f) => f.endsWith('.test.js')));
    for (const file of jestFiles) {
        if (file === 'scripts/protocol.test.js') continue;
        for (const title of jestTitles(read(file))) for (const id of title.match(ID) ?? []) add(id, `${file}: ${title}`);
    }
    for (const file of filesUnder('force-app/main/default/classes', (f) => /Test\.cls$/.test(f))) {
        for (const id of apexCitations(read(file))) add(id, file);
    }
    return byId;
}

const all = statements();
const cited = citations();

describe('the protocol', () => {
    test('every statement has an ID, a MUST, MUST NOT or MAY, and a status', () => {
        expect(all.length).toBeGreaterThan(50);
        for (const s of all.filter((x) => x.doc !== 'docs/rules.md')) {
            expect([s.id, /\b(MUST|MAY)\b/.test(s.text), ['in force', 'planned', 'retired'].includes(s.status)]).toEqual([s.id, true, true]);
        }
        const ids = all.map((s) => s.id);
        expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    });

    test.each(all.filter((s) => s.status === 'in force').map((s) => [s.id]))('%s is proved by a test', (id) => {
        expect([id, (cited.get(id) ?? []).length > 0]).toEqual([id, true]);
    });

    test('every ID a test names is a statement in force', () => {
        const inForce = new Set(all.filter((s) => s.status === 'in force').map((s) => s.id));
        expect([...cited.keys()].filter((id) => !inForce.has(id))).toEqual([]);
    });

    test('the check reads titles, describes and Apex comments the way the README says', () => {
        expect(jestTitles("describe('ACT-1 a', () => { test.each([[1]])('SHOW-2 b %s', () => {}); it(\"R6 c\", x); test('it\\'s DATA-1', y)")).toEqual([
            'ACT-1 a', 'SHOW-2 b %s', 'R6 c', "it\\'s DATA-1"
        ]);
        const apex = ['@IsTest', 'private class X {', '    // ACCESS-5 ACT-7', '    @IsTest', '    static void a() {}', '    @IsTest', '    static void b() {}', '}'].join('\n');
        expect(apexCitations(apex)).toEqual(['ACCESS-5', 'ACT-7']);
        expect('R13a R2 xR3 R4-y ACT-10'.match(ID)).toEqual(['R13a', 'R2', 'ACT-10']);
    });
});
