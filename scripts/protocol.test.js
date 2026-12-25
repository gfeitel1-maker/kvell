/**
 * Kvell's protocol (docs/protocol/README.md): every statement in force is named by a test, and
 * every ID a test names is a statement in force. Jest tests name IDs in their own or their
 * describe's title; Apex tests in a comment directly above @IsTest.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const PROTOCOL_DOCS = ['docs/protocol/access.md', 'docs/protocol/actions.md', 'docs/protocol/screens.md', 'docs/protocol/records.md', 'docs/protocol/rooms.md', 'docs/protocol/teachers.md', 'docs/protocol/leave.md', 'docs/protocol/setup.md', 'docs/protocol/kinds.md', 'docs/protocol/messages.md', 'docs/protocol/history.md', 'docs/protocol/import.md', 'docs/protocol/form.md', 'docs/protocol/api.md', 'docs/protocol/print.md', 'docs/protocol/file.md', 'docs/protocol/desktop.md', 'docs/protocol/cloud.md'];
const ID = /\b(?:ACCESS|ACT|SHOW|DATA|ROOMS|TEACH|LEAVE|SETUP|KIND|MSG|HIST|IMPORT|FORM|API|FILE|DESK|CLOUD|PRINT)-\d+\b|(?<![\w-])R\d+a?(?![\w-])/g;

/** A row written twice on one line ("| in force || LEAVE-18 |"): broken, not one long statement. */
const doubledRow = (line, idCell) => /\|\|/.test(line) || /\| [A-Z]+-\d+ \|/.test(line.slice(idCell.length));

/**
 * Every statement: { id, text, status, doc }. COVER's are the rules page's R rows (built = in force).
 * A row that starts like a statement but doesn't parse is returned as { id, broken: true }, so it
 * can't drop out of the check unseen.
 */
function statements() {
    const out = [];
    const rows = (doc, idPattern, rowPattern, status) => {
        for (const line of read(doc).split('\n')) {
            const start = new RegExp(`^\\| (${idPattern}) \\|`).exec(line);
            if (!start) continue;
            const m = doubledRow(line, start[0]) ? null : rowPattern.exec(line);
            out.push(m ? { id: m[1], text: m[2], status: status(m[3]), doc } : { id: start[1], broken: true, doc });
        }
    };
    for (const doc of PROTOCOL_DOCS) rows(doc, '[A-Z]+-\\d+', /^\| ([A-Z]+-\d+) \| (.+) \| (in force|planned|retired) \|$/, (s) => s);
    rows('docs/rules.md', 'R\\d+a?', /^\| (R\d+a?) \| (.+) \| (built|later \([a-z]+\)) \|$/, (s) => (s === 'built' ? 'in force' : 'planned'));
    return out;
}

/** Comments removed, so a commented-out test or citation never counts. */
function withoutComments(source) {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

// Built or fetched, never Kvell's own tests.
const SKIP = ['node_modules', 'dist', 'public', '.wrangler', 'target'];

function filesUnder(dir, keep) {
    const found = [];
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = path.join(dir, entry.name);
        if (entry.isDirectory() && SKIP.includes(entry.name)) continue;
        if (entry.isDirectory()) found.push(...filesUnder(rel, keep));
        else if (keep(rel)) found.push(rel);
    }
    return found;
}

const QUOTED = /^\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/;

/** The titles of every Jest test and describe: the quoted string first in test(, it(, describe( or test.each(...)(. */
function jestTitles(raw) {
    const source = withoutComments(raw);
    const titles = [];
    for (const m of source.matchAll(/\b(?:test|it|describe)(\.each)?\(/g)) {
        let at = m.index + m[0].length;
        if (m[1]) {
            // skip the .each table to its closing bracket, then expect the title's own (
            for (let depth = 1; depth > 0 && at < source.length; at++) depth += { '(': 1, ')': -1 }[source[at]] ?? 0;
            if (source[at] !== '(') continue;
            at++;
        }
        const title = QUOTED.exec(source.slice(at));
        if (title) titles.push(title[2]);
    }
    return titles;
}

/** The IDs in the comment lines directly above each @IsTest method in an Apex test class. */
function apexCitations(source) {
    const lines = source.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, '')).split('\n');
    const cited = [];
    lines.forEach((line, i) => {
        if (!/^\s*@IsTest\s*$/i.test(line) || /\bclass\b/.test(lines[i + 1] ?? '')) return;
        for (let j = i - 1; j >= 0 && /^\s*\/\//.test(lines[j]); j--) cited.push(...(lines[j].match(ID) ?? []));
    });
    return cited;
}

/** id -> the tests that name it, as "file: title". */
// Only tests that run: Jest's own (jest.config.js testMatch) and the Node files the checks on GitHub run (D168).
const RUN_BY_NODE = [...fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8').matchAll(/^\s*- run: node .*--test (\S+)$/gm)].map((m) => m[1]);
const JEST_FILES = ['core', 'salesforce', 'windows', 'cloudflare', 'scripts']
    .flatMap((part) => filesUnder(part, (f) => /__tests__\/.*\.test\.js$/.test(f) || /^scripts\/.*\.test\.js$/.test(f) || /^salesforce\/[^/]+\.test\.js$/.test(f)))
    .concat(RUN_BY_NODE);

const CASES = 'core/engine/rules/cases';

function citations() {
    const byId = new Map();
    const add = (id, where) => byId.set(id, [...(byId.get(id) ?? []), where]);
    for (const file of JEST_FILES) {
        if (file === 'scripts/protocol.test.js') continue;
        for (const title of jestTitles(read(file))) for (const id of title.match(ID) ?? []) add(id, `${file}: ${title}`);
    }
    // The coverage rules' cases, each run by scripts/coverCases.test.js, name their rules in "rules".
    for (const file of filesUnder(CASES, (f) => f.endsWith('.json'))) {
        for (const c of JSON.parse(read(file)).cases) for (const id of c.rules) add(id, `${file}: ${c.name}`);
    }
    for (const file of filesUnder('salesforce/force-app/main/default/classes', (f) => /Test\.cls$/.test(f))) {
        for (const id of apexCitations(read(file))) add(id, file);
    }
    return byId;
}

const all = statements();
const cited = citations();

describe('the protocol', () => {
    test('every statement has an ID, a MUST, MUST NOT or MAY, and a status', () => {
        expect(all.length).toBeGreaterThan(50);
        expect(all.filter((s) => s.broken).map((s) => `${s.doc}: ${s.id}`)).toEqual([]);
        for (const s of all.filter((x) => x.doc !== 'docs/rules.md')) {
            expect([s.id, /\b(MUST|MAY)\b/.test(s.text), ['in force', 'planned', 'retired'].includes(s.status)]).toEqual([s.id, true, true]);
        }
        const ids = all.map((s) => s.id);
        expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    });

    test('every protocol page in docs/protocol is read by this check, so a new part can\'t go unchecked', () => {
        const pages = fs.readdirSync(path.join(root, 'docs/protocol')).filter((f) => f.endsWith('.md') && f !== 'README.md').map((f) => `docs/protocol/${f}`);
        expect(pages.filter((p) => !PROTOCOL_DOCS.includes(p))).toEqual([]);
    });

    test.each(all.filter((s) => s.status === 'in force').map((s) => [s.id]))('%s is proved by a test', (id) => {
        expect([id, (cited.get(id) ?? []).length > 0]).toEqual([id, true]);
    });

    test('every ID a test names is a statement in force', () => {
        const inForce = new Set(all.filter((s) => s.status === 'in force').map((s) => s.id));
        expect([...cited.keys()].filter((id) => !inForce.has(id))).toEqual([]);
    });

    test('the coverage rules\' cases count as tests of the rules they name, and scripts/coverCases.test.js runs them', () => {
        expect(JEST_FILES).toContain('scripts/coverCases.test.js');
        expect(read('scripts/coverCases.test.js')).toContain(`'../${CASES}'`);
        expect((cited.get('R9') ?? []).some((where) => where.startsWith(`${CASES}/`))).toBe(true);
    });

    test('no test is skipped, focused or left to do, so every citation is a test that runs', () => {
        const held = /\b(?:test|it|describe)\.(?:skip|only|todo)\b|\b(?:xit|xtest|xdescribe|fit|fdescribe)\(/;
        expect(JEST_FILES.filter((f) => f !== 'scripts/protocol.test.js' && held.test(withoutComments(read(f))))).toEqual([]);
    });

    test('the check reads titles, describes and Apex comments the way the README says', () => {
        expect(jestTitles("// test('ACT-9 gone')\n/* it('ACCESS-8 gone') */\nfn(a)('R6 not a test'); test('kept')")).toEqual(['kept']);
        expect(jestTitles("test.each([[f(1)], [g(2)]])('R2 %s', () => {})")).toEqual(['R2 %s']);
        expect(apexCitations(['/*', '// ACT-3', '@IsTest', 'static void a() {}', '*/'].join('\n'))).toEqual([]);
        expect(jestTitles("describe('ACT-1 a', () => { test.each([[1]])('SHOW-2 b %s', () => {}); it(\"R6 c\", x); test('it\\'s DATA-1', y)")).toEqual([
            'ACT-1 a', 'SHOW-2 b %s', 'R6 c', "it\\'s DATA-1"
        ]);
        const apex = ['@IsTest', 'private class X {', '    // ACCESS-5 ACT-7', '    @IsTest', '    static void a() {}', '    @IsTest', '    static void b() {}', '}'].join('\n');
        expect(apexCitations(apex)).toEqual(['ACCESS-5', 'ACT-7']);
        expect('R13a R2 xR3 R4-y ACT-10'.match(ID)).toEqual(['R13a', 'R2', 'ACT-10']);
        const doubled = '| LEAVE-18 | Kvell MUST NOT do it. | in force || LEAVE-18 | Kvell MUST NOT do it. | in force |';
        expect([doubledRow(doubled, '| LEAVE-18 |'), doubledRow(doubled.replace('||', '| |'), '| LEAVE-18 |'), doubledRow(doubled.slice(0, 42), '| LEAVE-18 |')]).toEqual([true, true, false]);
    });
});
