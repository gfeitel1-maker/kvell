const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const rulesDoc = fs.readFileSync(path.join(root, 'docs/rules.md'), 'utf8');
// That every built rule has a test is checked with the rest of the protocol (protocol.test.js).

const { PROBLEM_KINDS } = require('../core/screens/lwc/coverageRules/coverageRules');
const kindsSection = rulesDoc.slice(rulesDoc.indexOf('## Problem kinds'));
const documented = [...kindsSection.matchAll(/^\| ([a-z][a-zA-Z]+) \| R/gm)].map((m) => m[1]);

describe('every problem kind is explained', () => {
    test('the rules page and the code list the same problem kinds', () => {
        expect([...documented].sort()).toEqual([...PROBLEM_KINDS].sort());
    });
});

describe('the coverage rules stand alone', () => {
    // Plain Node (salesforce/load-demo.mjs, skills/test/morning-test) and the Windows version load the rules
    // by their path, where `c/...` names mean nothing: so the rules import nothing at all.
    test('coverageRules.js has no import or require', () => {
        const source = fs.readFileSync(path.join(root, 'core/screens/lwc/coverageRules/coverageRules.js'), 'utf8');
        const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        expect(code.match(/^\s*import\b.*$|\bimport\s*\(|\brequire\s*\(|^\s*export\s.*\bfrom\s/gm)).toBeNull();
    });
});

describe('the rules have one doorway', () => {
    // The screens and the connector ask the rules through kvellRules alone, which asks the rules in Rust
    // built as WebAssembly, and take the plain date and time helpers from kvellDateTime, which keeps its
    // own. Anything that still reaches the rules in JavaScript (coverageRules) is named here, with why.
    const SKIP = ['node_modules', '.git', '.claude', '.sf', '.sfdx', 'coverage', 'dist', 'public', '.wrangler', '.screen-check', '__tests__'];
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) return SKIP.includes(e.name) ? [] : walk(full);
        return /\.[cm]?js$/.test(e.name) && !/\.test\.[cm]?js$/.test(e.name) ? [full] : [];
    });
    // Any way of naming the module in code: import or export from, import(), require(), in any quotes.
    const NAMES_RULES = /(['"`])(?:c\/coverageRules|[^'"`]*coverageRules\/coverageRules(?:\.js)?)\1/;
    const code = (f) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const REACHES = {
        'skills/test/morning-test/morning.mjs': 'the morning test, run by its path in plain Node, plans a day',
        'scripts/coverCases/recordCalls.js': 'records the rules\' cases from today\'s rules, wrapping each of their questions (scripts/coverCases/record.mjs)',
        'core/engine/compare/compare.mjs': 'records the answers of the rules in Rust about random centers, checking each against the rules in JavaScript while both are here (the Rust plan, step 2c)',
        'core/screens/lwc/coverageRules/coverageRules.js': 'the rules'
    };

    test('only the doorway and the named plain-Node parts reach coverageRules', () => {
        const reaching = walk(root).filter((f) => NAMES_RULES.test(code(f))).map((f) => path.relative(root, f).split(path.sep).join('/'));
        expect(reaching.sort()).toEqual(Object.keys(REACHES).filter((f) => f !== 'core/screens/lwc/coverageRules/coverageRules.js').sort());
    });

    test('the check sees every way of naming the rules', () => {
        for (const line of ["import { planDay } from 'c/coverageRules';", 'import { planDay } from "c/coverageRules";', "const r = await import('c/coverageRules');", "const r = require('../core/screens/lwc/coverageRules/coverageRules');", "export { planDay } from '../coverageRules/coverageRules.js';"]) {
            expect([line, NAMES_RULES.test(line)]).toEqual([line, true]);
        }
        expect(NAMES_RULES.test("import { planDay } from 'c/kvellRules';")).toBe(false);
    });

    // The doorway's calls (kvellRules.js says what each copies): a few large ones given the records,
    // and small ones given one record, a center's settings or an answer's fields. A call added here is
    // a call into the rules built as WebAssembly: give a screen's whole question one large call.
    const LARGE = ['planDay', 'coverFor', 'standInFor', 'nextOpenDay', 'usualDay', 'usualRoomBlocks', 'teachersAsOf', 'problemSubjects', 'programWhere'];
    const SMALL = [
        'dayStatus', 'groupCoverOptions', 'groupStandInOptions', 'activeOn', 'blockAppliesOn', 'isAvailability', 'blocksMeet', 'repeatOf', 'REPEATS',
        'datesOf', 'everyFewWeeks', 'repeatLanding', 'specialDaysOn', 'specialDayDates', 'programDayOccurs', 'programDayDates', 'openWeekdays',
        'isOpenOn', 'whyClosed', 'isUsableRatio', 'compareNames', 'coverPlaceId'
    ];

    // Each call is the rules' question of the same name (kvellRules.test.js asks every case of the rules
    // through it), save the two answered on the doorway's side, from what the rules are given.
    const QUESTIONS = require('./coverCases/questions');
    const COMPOSED = { coverFor: ['coverRefusal', 'coverOptions'], standInFor: ['absentAllDay', 'standInCovers', 'standInPieces', 'standInBlockIds', 'standInOptions'] };
    const ON_THIS_SIDE = ['compareNames', 'REPEATS'];

    test('the doorway offers its large and small calls, each the rules\' own, and says when they are ready', async () => {
        const doorway = require('../core/screens/lwc/kvellRules/kvellRules');
        expect(Object.keys(doorway).sort()).toEqual([...LARGE, ...SMALL, 'rulesReady', 'CoverRefused'].sort());
        for (const name of [...LARGE, ...SMALL].filter((n) => !ON_THIS_SIDE.includes(n))) {
            expect([name, (COMPOSED[name] ?? [name]).every((q) => QUESTIONS.includes(q))]).toEqual([name, true]);
        }
        await expect(doorway.rulesReady()).resolves.toBeUndefined();
    });

    test('no screen or the connector asks the rules about the same records in several pieces any more', () => {
        // The smaller questions the large calls are made of: asked by the rules' cases and the comparison of
        // the rules in Rust with them (core/engine/compare), never by a screen.
        const PIECES = /\b(coverOptions|coverRefusal|coverGroupOf|standInOptions|standInPieces|standInCovers|standInBlockIds|absentAllDay)\s*\(/;
        const COMPARE = path.join('core', 'engine', 'compare');
        const asking = walk(root).filter((f) => !f.includes('coverageRules') && !f.includes(`${path.sep}scripts${path.sep}`) && !f.includes(COMPARE) && PIECES.test(code(f)));
        expect(asking.map((f) => path.relative(root, f))).toEqual([]);
    });
});
