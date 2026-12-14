/**
 * The rules in Rust against the rules in JavaScript (the Rust plan, step 2): asks both the same
 * questions and fails on any difference.
 *
 *   node core/engine/compare/compare.mjs [--centers 2000] [--seed 12345] [--wasm path/to/kvell_engine_wasm.wasm]
 *
 * First every case file (core/engine/rules/cases) through the WebAssembly build, as the screens will ask
 * it (names put in order by the page's own collator); then a few thousand random made-up centers
 * (centers.mjs), each asked every question in scripts/coverCases/questions.js about a few of its days,
 * stretches, teachers and records. Each answer is compared whole, as the case files write it, fields in
 * order; a question that throws must throw the same (its name, and a refusal's kind) on both sides.
 *
 * The seed is new each run unless given, and printed: a difference prints the seed, the question and
 * both answers, so the same run can be made again.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { startEngine, encode, decode } from '../wasm/engine.mjs';
import { randomFrom, centerFrom, dateFrom } from './centers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../../..');
const QUESTIONS = createRequire(import.meta.url)(path.join(root, 'scripts/coverCases/questions.js'));
const flag = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : fallback;
};
const wasmPath = flag('wasm', path.join(root, 'core/engine/target/wasm32-unknown-unknown/release/kvell_engine_wasm.wasm'));
const centers = Number(flag('centers', '2000'));
const seed = Number(flag('seed', String(Math.floor(Math.random() * 2 ** 31))));

const js = await import(path.join(root, 'core/screens/lwc/coverageRules/coverageRules.js'));
const engine = await startEngine(fs.readFileSync(wasmPath));

/** What a question gives: its answer, or what it threw. */
function outcome(run) {
    try {
        return encode(run());
    } catch (e) {
        return `throws ${JSON.stringify({ name: e?.name ?? null, kind: e?.kind ?? null })}`;
    }
}

const differences = [];
const asked = Object.fromEntries(QUESTIONS.map((q) => [q, 0]));
let total = 0;

/** Asks both rules one question; `held` is the token for `data` when the question is given the records. */
function compare(where, question, args, held) {
    asked[question]++;
    total++;
    const want = outcome(() => js[question](...args));
    const have = outcome(() => engine.ask(question, ...args.map((a, i) => (held && i === held.at ? held.token : a))));
    if (want !== have) differences.push(difference(where, question, encode(args), want, have));
}

/** A difference, shown from a little before where the two answers part. */
function difference(where, question, args, javascript, rust) {
    let i = 0;
    while (i < javascript.length && javascript[i] === rust[i]) i++;
    const from = Math.max(0, i - 300);
    const cut = (text) => `${from ? '…' : ''}${text.slice(from, i + 300)}${text.length > i + 300 ? '…' : ''}`;
    return { where, question, args: args.length > 2000 ? `${args.slice(0, 2000)}…` : args, javascript: cut(javascript), rust: cut(rust) };
}

// 1. Every case, through the WebAssembly build.
const DIR = path.join(root, 'core/engine/rules/cases');
let cases = 0;
for (const file of fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()) {
    const { centers: kept, cases: list } = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
    for (const c of list) {
        const args = c.with.map((a) => decode(a?.$center ? kept[a.$center] : a));
        const have = outcome(() => engine.ask(c.ask, ...args));
        const wantText = c.throws ? `throws ${JSON.stringify(c.throws)}` : encode(decode(c.answer));
        cases++;
        if (wantText !== have) differences.push(difference(`case ${file}: ${c.name}`, c.ask, '', wantText, have));
    }
}

// 2. Random made-up centers.
const started = Date.now();
const r = randomFrom(seed);
const FIRST = '2026-12-07';
// Two weeks, so absences, covers, special days and programs often meet on the days asked about.
const DAYS = 14;
for (let n = 0; n < centers; n++) {
    const data = centerFrom(r, FIRST, DAYS);
    const token = engine.hold(data);
    const withData = (at) => ({ at, token });
    const where = `center ${n}`;
    const dates = Array.from({ length: 3 }, () => (r.chance(0.03) ? r.pick(['2026-02-30', 'soon', '2026-12-6']) : dateFrom(FIRST, DAYS, r)));
    for (const date of dates) {
        compare(where, 'planDay', [data, date], withData(0));
        compare(where, 'usualDay', [data, date], withData(0));
        compare(where, 'usualRoomBlocks', [data, date], withData(0));
        let plan = null;
        try {
            plan = js.planDay(data, date);
        } catch {
            // A day the rules can't plan was compared above.
        }
        if (plan) {
            compare(where, 'dayStatus', [plan]);
            for (const p of plan.problems.slice(0, 6)) compare(where, 'problemSubjects', [p, data], withData(1));
        }
        const places = [...data.rooms.map((x) => x.id), ...data.programs.map((p) => p.id), 'nowhere'];
        for (let k = 0; k < 2; k++) {
            const place = r.pick(places);
            const [start, end] = r.chance(0.05) ? r.pick([['09:00', '09:00'], ['09:03', '10:00'], ['nine', '10:00']]) : (() => {
                const a = 6 * 60 + r.int(0, 48) * 15;
                const b = a + r.int(1, 16) * 15;
                const t = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
                return [t(a), t(Math.min(b, 24 * 60))];
            })();
            compare(where, 'coverRefusal', [data, date, place, start, end], withData(0));
            compare(where, 'coverOptions', [data, date, place, start, end], withData(0));
            try {
                const options = js.coverOptions(data, date, place, start, end);
                compare(where, 'groupCoverOptions', [options]);
                for (const o of options.slice(0, 3)) compare(where, 'coverGroupOf', [o.facts]);
            } catch {
                // A refused or unplannable stretch was compared above.
            }
        }
        const absent = data.absences.filter((a) => a.date === date).map((a) => a.teacherId);
        const teacherId = absent.length && r.chance(0.8) ? r.pick(absent) : r.pick(data.teachers).id;
        for (const q of ['standInPieces', 'standInOptions']) compare(where, q, [data, date, teacherId], withData(0));
        for (const q of ['standInCovers', 'standInBlockIds', 'absentAllDay']) compare(where, q, [data, date, teacherId], withData(0));
        try {
            compare(where, 'groupStandInOptions', [js.standInOptions(data, date, teacherId).options]);
        } catch {
            // Compared above.
        }
        compare(where, 'teachersAsOf', [data, date], withData(0));
        compare(where, 'isOpenOn', [data.center, date]);
        compare(where, 'whyClosed', [data.center, date]);
        for (const t of data.teachers) compare(where, 'activeOn', [t, date]);
        for (const b of data.usualBlocks) compare(where, 'blockAppliesOn', [b, date]);
        for (const d of data.center.specialDays) compare(where, 'specialDaysOn', [[d], date]);
        for (const d of data.programDays) compare(where, 'programDayOccurs', [d, date]);
    }
    // Looking ahead plans up to a year of days on each side: a few centers only.
    if (n % 25 === 0) compare(where, 'nextOpenDay', [data, dates[0]], withData(0));
    for (const b of data.usualBlocks) {
        for (const q of ['repeatOf', 'datesOf', 'everyFewWeeks', 'repeatLanding', 'isAvailability']) compare(where, q, [b]);
        compare(where, 'blocksMeet', [b, r.pick(data.usualBlocks)]);
    }
    for (const d of data.center.specialDays) compare(where, 'specialDayDates', [d, FIRST, dateFrom(FIRST, 60, r)]);
    for (const d of data.programDays) compare(where, 'programDayDates', [d, FIRST, dateFrom(FIRST, 60, r)]);
    for (const p of data.programs) compare(where, 'programWhere', [data, p], withData(0));
    for (const c of data.covers) compare(where, 'coverPlaceId', [c]);
    compare(where, 'openWeekdays', [data.center]);
    for (const g of data.ageGroups) compare(where, 'isUsableRatio', [g.childrenPerTeacher]);
    const names = [...data.teachers.map((t) => t.name), ...data.rooms.map((x) => x.name), ...data.programs.map((p) => p.name)];
    for (let k = 0; k < 6; k++) compare(where, 'compareNames', [r.pick(names), r.pick(names)]);
    engine.release(token);
}

const seconds = ((Date.now() - started) / 1000).toFixed(1);
const unasked = QUESTIONS.filter((q) => !asked[q]);
console.log(`Seed ${seed}: ${cases} cases through the WebAssembly build; ${centers} random centers, ${total} questions in ${seconds}s.`);
console.log(Object.entries(asked).map(([q, n]) => `${q} ${n}`).join(', '));
if (engine.heldCount() !== 0) differences.push({ where: 'memory', question: 'release', args: '', javascript: '0 held', rust: `${engine.heldCount()} held` });
if (unasked.length) differences.push({ where: 'coverage', question: unasked.join(', '), args: '', javascript: 'asked', rust: 'never asked' });
if (differences.length) {
    for (const d of differences.slice(0, 10)) console.log(`\n${d.where}: ${d.question}(${d.args})\n  JavaScript: ${d.javascript}\n  Rust:       ${d.rust}`);
    console.log(`\n${differences.length} differences (seed ${seed}; run again with --seed ${seed}).`);
    process.exit(1);
}
console.log('No differences.');
