const fs = require('fs');
const path = require('path');
const { readSource } = require('./lib/sourceFiles');

const root = path.join(__dirname, '..');
const rulesDoc = fs.readFileSync(path.join(root, 'docs/rules.md'), 'utf8');
// That every built rule has a test is checked with the rest of the protocol (protocol.test.js).

const kindsSection = rulesDoc.slice(rulesDoc.indexOf('## Problem kinds'));
const documented = [...kindsSection.matchAll(/^\| ([a-z][a-zA-Z]+) \| R/gm)].map((m) => m[1]);

// What the rules in Rust report when asked every one of their cases (core/engine/rules/cases), as the
// build every part ships: every problem kind a plan reports, and every reason a need is unknown.
const CASES = path.join(root, 'core/engine/rules/cases');
function reported() {
    const { startEngineNow, decode } = require('../core/screens/lwc/kvellEngine/kvellEngine');
    const engine = startEngineNow(require('../core/engine/wasm/compiled').default);
    const found = { kinds: new Set(), needUnknown: new Set() };
    const look = (x) => {
        if (Array.isArray(x)) return x.forEach(look);
        if (!x || typeof x !== 'object') return;
        if (Array.isArray(x.problems)) for (const p of x.problems) if (p?.kind) found.kinds.add(p.kind);
        if (typeof x.needUnknown === 'string') found.needUnknown.add(x.needUnknown);
        Object.values(x).forEach(look);
    };
    for (const f of fs.readdirSync(CASES).filter((n) => n.endsWith('.json'))) {
        const { centers, cases } = JSON.parse(fs.readFileSync(path.join(CASES, f), 'utf8'));
        for (const c of cases) {
            try {
                look(engine.ask(c.ask, ...c.with.map((a) => decode(a?.$center ? centers[a.$center] : a))));
            } catch {
                // A refusal reports no problem.
            }
        }
    }
    return found;
}

describe('every problem kind is explained', () => {
    const found = reported();

    test('the rules page lists every problem kind the rules report, and no other', () => {
        expect(found.kinds.size).toBeGreaterThan(10);
        expect([...documented].sort()).toEqual([...found.kinds].sort());
    });

    test('the tests\' lists of problem kinds and of reasons a need is unknown are the ones the rules report', () => {
        const { PROBLEM_KINDS, NEED_UNKNOWN_REASONS } = require('../core/preview/testRules');
        expect([...PROBLEM_KINDS].sort()).toEqual([...found.kinds].sort());
        expect([...NEED_UNKNOWN_REASONS].sort()).toEqual([...found.needUnknown].sort());
    });
});

describe('the page\'s side of the rules stands alone', () => {
    // Plain Node (the comparison, the engine's own tests) loads it by its path, where `c/...` names mean
    // nothing: so it imports nothing at all.
    test('kvellEngine.ts has no import or require', () => {
        const source = readSource(path.join(root, 'core/screens/lwc/kvellEngine/kvellEngine.ts'));
        const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        expect(code.match(/^\s*import\b.*$|\bimport\s*\(|\brequire\s*\(|^\s*export\s.*\bfrom\s/gm)).toBeNull();
    });
});

describe('the rules have one doorway', () => {
    // The screens and the connector ask the rules through kvellRules alone, which asks the rules in Rust
    // built as WebAssembly, and take the plain date and time helpers from kvellDateTime, which keeps its
    // own. The rules in JavaScript (coverageRules) are gone (the Rust plan, step 2c): nothing names them,
    // but the script that takes them from history to check the recording again by hand (not in CI).
    const FROM_HISTORY = ['core/engine/compare/againstJavaScript.mjs'];
    // Every source file, `.js` and `.ts` (a screen written in TypeScript is held to the same rules).
    const { sourcesUnder } = require('./lib/sourceFiles');
    const walk = (dir) => sourcesUnder(dir);
    // Any way of naming the module in code: import or export from, import(), require(), jest.mock, in any quotes.
    const NAMES_RULES = /(['"`])(?:c\/coverageRules|[^'"`]*coverageRules\/coverageRules(?:\.js)?)\1/;
    const code = (f) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

    test('the rules in JavaScript are gone, and nothing reaches for them', () => {
        expect(fs.existsSync(path.join(root, 'core/screens/lwc/coverageRules'))).toBe(false);
        const reaching = walk(root).filter((f) => f !== __filename && NAMES_RULES.test(code(f))).map((f) => path.relative(root, f).split(path.sep).join('/'));
        expect(reaching).toEqual(FROM_HISTORY);
        // And it takes them from history only: `git show` at one commit, never from the working tree.
        expect(fs.readFileSync(path.join(root, FROM_HISTORY[0]), 'utf8')).toMatch(/execFileSync\('git', \['show', `\$\{FROM\}:core\/screens\/lwc\/coverageRules\/coverageRules\.js`\]/);
    });

    test('the check reads a screen written in TypeScript too (planted)', () => {
        const os = require('os');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-rules-planted-'));
        try {
            fs.mkdirSync(path.join(dir, 'lwc/aThing'), { recursive: true });
            fs.writeFileSync(path.join(dir, 'lwc/aThing/aThing.ts'), "import { planDay } from 'c/coverageRules';\nexport const a = planDay;\nconst x = coverOptions(1);\n");
            fs.writeFileSync(path.join(dir, 'lwc/aThing/aThing.d.ts'), 'export {};\n');
            const found = walk(dir);
            expect(found.map((f) => path.relative(dir, f))).toEqual(['lwc/aThing/aThing.ts']);
            expect(found.filter((f) => NAMES_RULES.test(code(f)))).toHaveLength(1);
            expect(found.filter((f) => /\b(coverOptions)\s*\(/.test(code(f)))).toHaveLength(1);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('the check sees every way of naming the rules', () => {
        for (const line of ["import { planDay } from 'c/coverageRules';", 'import { planDay } from "c/coverageRules";', "const r = await import('c/coverageRules');", "const r = require('../core/screens/lwc/coverageRules/coverageRules');", "export { planDay } from '../coverageRules/coverageRules.js';"]) {
            expect([line, NAMES_RULES.test(line)]).toEqual([line, true]);
        }
        expect(NAMES_RULES.test("import { planDay } from 'c/kvellRules';")).toBe(false);
    });

    // The doorway's calls (kvellRules.ts says what each copies): a few large ones given the records,
    // and small ones given one record, a center's settings or an answer's fields. A call added here is
    // a call into the rules built as WebAssembly: give a screen's whole question one large call.
    const LARGE = ['planDay', 'coverFor', 'couldGoIn', 'standInFor', 'nextOpenDay', 'usualDay', 'usualHours', 'usualHoursOf', 'requestChecks', 'dayHours', 'usualRoomBlocks', 'teachersAsOf', 'problemSubjects', 'programWhere', 'takenFrom'];
    const SMALL = [
        'dayStatus', 'groupCoverOptions', 'groupStandInOptions', 'groupCouldGoIn', 'activeOn', 'hasLeft', 'startsOn', 'choosable', 'onTheList', 'blockAppliesOn', 'isAvailability', 'blocksMeet', 'repeatOf', 'REPEATS',
        'datesOf', 'everyFewWeeks', 'repeatLanding', 'specialDaysOn', 'specialDayDates', 'programDayOccurs', 'programDayDates', 'openWeekdays',
        'isOpenOn', 'whyClosed', 'isUsableRatio', 'compareNames', 'coverPlaceId', 'weekOfCycle', 'cycleWeeks'
    ];

    // Each call is the rules' question of the same name (kvellRules.test.js asks every case of the rules
    // through it), save the two answered on the doorway's side, from what the rules are given.
    const QUESTIONS = require('./coverCases/questions');
    const COMPOSED = { coverFor: ['coverRefusal', 'coverOptions'], standInFor: ['absentAllDay', 'standInCovers', 'standInPieces', 'standInBlockIds', 'standInOptions'] };
    const OWN_CASES = ['takenFrom']; // asked of the rules in scripts/taken.test.js, and in no list of the recorded cases'
    const ON_THIS_SIDE = ['compareNames', 'REPEATS', 'hasLeft', 'choosable', 'onTheList', 'startsOn'];

    test('the doorway offers its large and small calls, each the rules\' own, and says when they are ready', async () => {
        const doorway = require('../core/screens/lwc/kvellRules/kvellRules');
        expect(Object.keys(doorway).sort()).toEqual([...LARGE, ...SMALL, 'rulesReady', 'onRulesBack'].sort());
        for (const name of [...LARGE, ...SMALL].filter((n) => !ON_THIS_SIDE.includes(n) && !OWN_CASES.includes(n))) {
            expect([name, (COMPOSED[name] ?? [name]).every((q) => QUESTIONS.includes(q))]).toEqual([name, true]);
        }
        await expect(doorway.rulesReady()).resolves.toBeUndefined();
    });

    test('no screen or the connector asks the rules about the same records in several pieces any more', () => {
        // The smaller questions the large calls are made of: asked by tests, the rules' cases and the
        // comparison (core/engine/compare), never by a screen.
        const PIECES = /\b(coverOptions|coverRefusal|coverGroupOf|standInOptions|standInPieces|standInCovers|standInBlockIds|absentAllDay)\s*\(/;
        const COMPARE = path.join('core', 'engine', 'compare');
        const isTest = (f) => f.includes(`${path.sep}__tests__${path.sep}`) || /\.test\.[cm]?[jt]s$/.test(f);
        const asking = walk(root).filter((f) => !isTest(f) && !f.includes(`${path.sep}scripts${path.sep}`) && !f.includes(COMPARE) && PIECES.test(code(f)));
        expect(asking.map((f) => path.relative(root, f))).toEqual([]);
    });
});
