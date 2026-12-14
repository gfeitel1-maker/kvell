/**
 * The rules in Rust against the rules in JavaScript (the Rust plan, step 2): asks both the same
 * questions and fails on any difference.
 *
 *   node core/engine/compare/compare.mjs [--centers 1000] [--seeds 1,2,3 | --seed 12345] [--wasm path/to/kvell_engine_wasm.wasm]
 *
 * First every case file (core/engine/rules/cases) through the WebAssembly build, as the screens will ask
 * it (names put in order by the page's own collator); then, for each seed, random made-up centers
 * (centers.mjs), each asked every question in scripts/coverCases/questions.js about a few of its days,
 * stretches, teachers and records. Each answer is compared whole, as the case files write it, fields in
 * order; a question that throws must throw the same: its name, a refusal's kind, and for an Error or a
 * CoverRefused the words a person reads.
 *
 * One center in ten is misshapen (centers.mjs, misshape), and is held to the rule for misshapen records
 * (core/engine/rules/cases/README.md): where JavaScript throws, Rust must throw the same (a TypeError may
 * have other words); where JavaScript answers, Rust answers the same. The one exception is a center whose
 * only breaks are lists sent as text, the deliberate difference: there Rust may refuse with a TypeError
 * where JavaScript answers or refuses for another reason (counted and shown).
 *
 * The centers and the questions asked about them come from two random streams of the same seed, so a
 * change to the questions never changes the centers. A seed is new each run unless given; it is printed
 * first, and a difference ends with the line that runs the same again. The made-up days must reach every
 * fact a cover can show (each status, each effect on other rooms, each reason a stand-in misses part of
 * the day, a stand-in's piece in a program, a stand-in who is out part of the day themself): with 500 centers or more, each must come up at least 20 times, or the run fails.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { startEngine, encode, decode } from '../../screens/lwc/kvellEngine/kvellEngine.js';
import { randomFrom, centerFrom, dateFrom, misshape } from './centers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../../..');
const QUESTIONS = createRequire(import.meta.url)(path.join(root, 'scripts/coverCases/questions.js'));
const flag = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : fallback;
};
const centers = Number(flag('centers', '1000'));
const seeds = (flag('seeds', null) ?? flag('seed', String(Math.floor(Math.random() * 2 ** 31)))).split(',').map(Number);
const rerun = (seed) => `node core/engine/compare/compare.mjs --seed ${seed} --centers ${centers}`;
// The seeds first, before anything else can stop the run.
console.log(`Seeds ${seeds.join(', ')}, ${centers} centers each.`);

const wasmPath = flag('wasm', path.join(root, 'core/engine/target/wasm32-unknown-unknown/release/kvell_engine_wasm.wasm'));
const js = await import(path.join(root, 'core/screens/lwc/coverageRules/coverageRules.js'));
const engine = await startEngine(fs.readFileSync(wasmPath));

/** What a thrown error shows: its name and kind, and the words a person reads for an Error or a CoverRefused. */
function thrown(e) {
    const words = e?.name === 'Error' || e?.name === 'CoverRefused' ? { message: e.message } : {};
    return `throws ${JSON.stringify({ name: e?.name ?? null, kind: e?.kind ?? null, ...words })}`;
}

/** What a question gives: its answer, or what it threw. */
function outcome(run) {
    try {
        return encode(run());
    } catch (e) {
        return thrown(e);
    }
}

const differences = [];
const asked = Object.fromEntries(QUESTIONS.map((q) => [q, 0]));
const refusedWhereAnswered = {};
let total = 0;

/** A difference, shown from a little before where the two answers part. */
function difference(where, question, args, javascript, rust) {
    let i = 0;
    while (i < javascript.length && javascript[i] === rust[i]) i++;
    const from = Math.max(0, i - 300);
    const cut = (text) => `${from ? '…' : ''}${text.slice(from, i + 300)}${text.length > i + 300 ? '…' : ''}`;
    return { where, question, args: args.length > 2000 ? `${args.slice(0, 2000)}…` : args, javascript: cut(javascript), rust: cut(rust) };
}

const TYPE_ERROR = 'throws {"name":"TypeError","kind":null}';

/**
 * Asks both rules one question; `held` is the token for the records when one argument is them. `breaks`
 * are the ways the center was misshapen (none for most): Rust may refuse with a TypeError where
 * JavaScript does otherwise only when every break is a list sent as text.
 */
function compare(where, question, args, held, breaks) {
    asked[question]++;
    total++;
    const want = outcome(() => js[question](...args));
    const have = outcome(() => engine.ask(question, ...args.map((a, i) => (held && i === held.at ? held.token : a))));
    // Equal includes two TypeErrors whatever their words: a TypeError's words aren't compared.
    if (want === have) return;
    if (breaks.length && breaks.every((b) => b === 'listAsText') && have === TYPE_ERROR) {
        // Rust refuses the list sent as text; JavaScript reads it letter by letter and answers, or
        // refuses later for another reason (a room it then can't find).
        const key = want.startsWith('throws') ? `${question} (JavaScript ${JSON.parse(want.slice(7)).name})` : question;
        refusedWhereAnswered[key] = (refusedWhereAnswered[key] ?? 0) + 1;
        return;
    }
    differences.push(difference(where, question, encode(args), want, have));
}

// 1. Every case, through the WebAssembly build.
const DIR = path.join(root, 'core/engine/rules/cases');
let cases = 0;
for (const file of fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()) {
    const { centers: kept, cases: list } = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
    for (const c of list) {
        const args = c.with.map((a) => decode(a?.$center ? kept[a.$center] : a));
        const have = outcome(() => engine.ask(c.ask, ...args));
        const want = c.throws ? `throws ${JSON.stringify(c.throws)}` : encode(decode(c.answer));
        cases++;
        if (want !== have) differences.push(difference(`case ${file}: ${c.name}`, c.ask, '', want, have));
    }
}

// 2. Random made-up centers: two weeks from a Monday, from the last days of a year, and around a leap day.
const STARTS = ['2026-12-07', '2027-12-27', '2028-02-24'];
const DAYS = 14;
const STATUSES = ['inThisRoom', 'covering', 'inRoom', 'onShift', 'doubleBooked', 'absent', 'break', 'planning', 'notScheduled'];
const EFFECTS = ['under', 'noLead'];
const MISSES = ['absent', 'notAvailable'];
const STAND_INS = ['piece in a program', 'stand-in out themself'];
const seen = Object.fromEntries([...STATUSES.map((k) => `status ${k}`), ...EFFECTS.map((k) => `effect ${k}`), ...MISSES.map((k) => `misses ${k}`), ...STAND_INS].map((k) => [k, 0]));
const tally = (key) => {
    if (key in seen) seen[key]++;
};
const time = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const started = Date.now();
let misshapen = 0;

for (const seed of seeds) {
    const rc = randomFrom(seed); // the centers
    const r = randomFrom((seed ^ 0x9e3779b9) >>> 0); // the questions asked about them
    for (let n = 0; n < centers; n++) {
        const first = rc.pick(STARTS);
        const data = centerFrom(rc, first, DAYS);
        const breaks = rc.chance(0.1) ? misshape(rc, data) : [];
        if (breaks.length) misshapen++;
        const token = engine.hold(data);
        const withData = (at) => ({ at, token });
        const where = `seed ${seed}, center ${n}${breaks.length ? ` (misshapen: ${breaks.join(', ')})` : ''}`;
        const ask = (question, args, held) => compare(where, question, args, held, breaks);
        const list = (key) => (Array.isArray(data[key]) ? data[key].filter((x) => x && typeof x === 'object') : []);
        const specialDays = Array.isArray(data.center?.specialDays) ? data.center.specialDays.filter((x) => x && typeof x === 'object') : [];
        const busy = list('absences').map((a) => a.date);
        const dates = Array.from({ length: 3 }, () => (r.chance(0.03) ? r.pick(['2026-02-30', 'soon', '2026-12-6', undefined]) : busy.length && r.chance(0.5) ? r.pick(busy) : dateFrom(first, DAYS, r)));
        for (const date of dates) {
            ask('planDay', [data, date], withData(0));
            ask('usualDay', [data, date], withData(0));
            ask('usualRoomBlocks', [data, date], withData(0));
            let plan = null;
            try {
                plan = js.planDay(data, date);
            } catch {
                // A day the rules can't plan was compared above.
            }
            if (plan) {
                ask('dayStatus', [plan]);
                // Now and then without the records, as a screen may ask about a problem that needs none.
                for (const p of plan.problems.slice(0, 6)) {
                    if (r.chance(0.1)) ask('problemSubjects', [p, undefined]);
                    else ask('problemSubjects', [p, data], withData(1));
                }
            }
            const places = [...list('rooms').map((x) => x.id), ...list('programs').map((p) => p.id), 'nowhere'];
            for (let k = 0; k < 2; k++) {
                const place = r.pick(places);
                const [start, end] = r.chance(0.05)
                    ? r.pick([['09:00', '09:00'], ['09:03', '10:00'], ['nine', '10:00'], [undefined, '10:00']])
                    : (() => {
                          const a = 6 * 60 + r.int(0, 48) * 15 + (r.chance(0.3) ? r.pick([5, 10]) : 0);
                          const b = a + r.int(1, 16) * 15 + (r.chance(0.3) ? r.pick([5, 10]) : 0);
                          return [time(a), time(Math.min(b, 24 * 60))];
                      })();
                ask('coverRefusal', [data, date, place, start, end], withData(0));
                ask('coverOptions', [data, date, place, start, end], withData(0));
                try {
                    const options = js.coverOptions(data, date, place, start, end);
                    for (const o of options) {
                        for (const f of o.facts) tally(`status ${f.status}`);
                        for (const e of o.effects) tally(`effect ${e.kind}`);
                    }
                    ask('groupCoverOptions', [options]);
                    for (const o of options.slice(0, 3)) ask('coverGroupOf', [o.facts]);
                } catch {
                    // A refused or unplannable stretch was compared above.
                }
            }
            const absent = list('absences').filter((a) => a.date === date).map((a) => a.teacherId);
            const teachers = list('teachers');
            const teacherId = absent.length && r.chance(0.8) ? r.pick(absent) : teachers.length ? r.pick(teachers).id : 't0';
            for (const q of ['standInPieces', 'standInOptions', 'standInCovers', 'standInBlockIds', 'absentAllDay']) ask(q, [data, date, teacherId], withData(0));
            try {
                const { pieces, options } = js.standInOptions(data, date, teacherId);
                for (const p of pieces) if (p.programId) tally('piece in a program');
                for (const o of options) {
                    for (const m of o.misses) tally(`misses ${m.why}`);
                    if (o.out?.length) tally('stand-in out themself');
                }
                ask('groupStandInOptions', [options]);
            } catch {
                // Compared above.
            }
            ask('teachersAsOf', [data, date], withData(0));
            ask('isOpenOn', [data.center, date]);
            ask('whyClosed', [data.center, date]);
            for (const t of list('teachers')) ask('activeOn', [t, date]);
            for (const b of list('usualBlocks').slice(0, 40)) ask('blockAppliesOn', [b, date]);
            for (const d of specialDays) ask('specialDaysOn', [[d], date]);
            for (const d of list('programDays')) ask('programDayOccurs', [d, date]);
        }
        // Looking ahead plans day after day until one opens: one center in four.
        if (n % 4 === 0) ask('nextOpenDay', [data, dates[0]], withData(0));
        for (const b of list('usualBlocks').slice(0, 40)) {
            for (const q of ['repeatOf', 'datesOf', 'everyFewWeeks', 'repeatLanding', 'isAvailability']) ask(q, [b]);
            ask('blocksMeet', [b, r.pick(list('usualBlocks'))]);
        }
        for (const d of specialDays) ask('specialDayDates', [d, first, dateFrom(first, 60, r)]);
        for (const d of list('programDays')) ask('programDayDates', [d, first, dateFrom(first, 60, r)]);
        for (const p of list('programs')) ask('programWhere', [data, p], withData(0));
        for (const c of list('covers')) ask('coverPlaceId', [c]);
        ask('openWeekdays', [data.center]);
        for (const g of list('ageGroups')) ask('isUsableRatio', [g.childrenPerTeacher]);
        const names = [...list('teachers').map((t) => t.name), ...list('rooms').map((x) => x.name), ...list('programs').map((p) => p.name)];
        for (let k = 0; k < 6 && names.length; k++) ask('compareNames', [r.pick(names), r.pick(names)]);
        engine.release(token);
    }
}

const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(`${cases} cases through the WebAssembly build; ${centers * seeds.length} random centers (${misshapen} misshapen), ${total} questions in ${seconds}s.`);
console.log(`Asked: ${Object.entries(asked).map(([q, n]) => `${q} ${n}`).join(', ')}`);
console.log(`Came up: ${Object.entries(seen).map(([k, n]) => `${k} ${n}`).join(', ')}`);
const refusals = Object.entries(refusedWhereAnswered);
if (refusals.length) console.log(`Lists sent as text that Rust refused, where JavaScript answered or refused otherwise (allowed): ${refusals.map(([q, n]) => `${q} ${n}`).join(', ')}`);
const unasked = QUESTIONS.filter((q) => !asked[q]);
if (engine.heldCount() !== 0) differences.push({ where: 'memory', question: 'release', args: '', javascript: '0 held', rust: `${engine.heldCount()} held` });
if (unasked.length) differences.push({ where: 'coverage', question: unasked.join(', '), args: '', javascript: 'asked', rust: 'never asked' });
const rare = Object.entries(seen).filter(([, n]) => n < 20);
if (centers * seeds.length >= 500 && rare.length) differences.push({ where: 'the made-up centers', question: rare.map(([k]) => k).join(', '), args: '', javascript: 'at least 20 times', rust: rare.map(([, n]) => n).join(', ') });
if (differences.length) {
    for (const d of differences.slice(0, 10)) console.log(`\n${d.where}: ${d.question}(${d.args})\n  JavaScript: ${d.javascript}\n  Rust:       ${d.rust}`);
    console.log(`\n${differences.length} differences. Run again with:`);
    for (const seed of seeds) console.log(`  ${rerun(seed)}`);
    process.exit(1);
}
console.log('No differences.');
