/**
 * The rules in Rust held to the answers the rules in JavaScript gave, recorded before they were removed
 * (the Rust plan, step 2c).
 *
 *   node core/engine/compare/compare.mjs [--centers 1000] [--seeds 1,2,3 | --seed 12345] [--wasm path/to/kvell_engine_wasm.wasm] [--record [--accept-changes]] [--against path/to/coverageRules.mjs]
 *
 * First every case file (core/engine/rules/cases) through the WebAssembly build, as the screens ask it
 * (names put in order by the page's own collator). Then, for each seed, random made-up centers
 * (centers.mjs), each asked every question in scripts/coverCases/questions.js about a few of its days,
 * stretches, teachers and records. An answer is what the case files write, fields in order, or what was
 * thrown: its name, a refusal's kind, and for an Error or a CoverRefused the words a person reads.
 *
 * recorded.json holds, for seeds 1, 2 and 3 with 1,000 centers each, a fingerprint of what each center
 * was asked and one of each question's answers about it. They were recorded while both rules were
 * here, every answer from Rust checked against JavaScript's: equal, or the one deliberate difference for
 * misshapen records (core/engine/rules/cases/README.md, "Misshapen records": a list sent as text, which
 * Rust refuses with a TypeError). A recorded seed's answers must match them: a difference names the
 * center and the question and shows what Rust answers now.
 *
 * What a center was asked is only what comes from the center and the random streams, never from an
 * answer: a question asked about an answer (a plan's status, a problem's subjects, a list of options
 * grouped) counts among that question's answers, and the choices made about answers come from a
 * stream of their own, one per center, so a change at one center moves no other center's. So a changed
 * answer always shows as a changed answer, at the centers it changed; "the questions asked no
 * longer match" means centers.mjs or this file changed what they ask, and the recording can't say
 * anything until they are put back.
 *
 * `--record` writes the recording again, from Rust alone, only for a deliberate change to the rules. It
 * lists every center and question whose answers changed, and writes nothing if any did, unless
 * `--accept-changes` is given too: then it ends by saying how many answers it accepted, and the pull
 * request says which changed and why. If the questions asked changed, it writes nothing, even with
 * `--accept-changes`: put them back first.
 *
 * `--against` also asks every question of the rules in JavaScript at that path and fails on any answer
 * that differs (but for the misshapen-records difference above). againstJavaScript.mjs runs it, to
 * check the recording again; it is not part of CI.
 *
 * Any other seed has no recording: it is asked to find a question that breaks the engine (a `stopped`
 * error), which fails the run, and nothing else is compared (the nightly run, compare-nightly.yml).
 *
 * The centers and the questions asked about them come from two random streams of the same seed, so a
 * change to the questions never changes the centers. A seed is new each run unless given; it is printed
 * first, and a failure ends with the line that runs the same again. The made-up days must reach every
 * fact a cover can show (each status, each effect on other rooms, each reason a stand-in misses part of
 * the day, a stand-in's piece in a program, a stand-in who is out part of the day themself): with 500 centers or more, each must come up at least 20 times, or the run fails.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { startEngine, startEngineNow, encode, decode } from '../../screens/lwc/kvellEngine/kvellEngine.ts';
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
const record = process.argv.includes('--record');
// Recorded on the pinned Node only (.nvmrc): name order depends on Node's language data (scripts/pinnedNode.js).
const refusal = record ? createRequire(import.meta.url)(path.join(root, 'scripts/pinnedNode.js')).recordingRefusal() : null;
if (refusal) {
    console.log(refusal);
    process.exit(1);
}
const acceptChanges = process.argv.includes('--accept-changes');
const RECORDED = path.join(here, 'recorded.json');
// The rules in JavaScript, when the answers are checked against them too (againstJavaScript.mjs).
const againstPath = flag('against', null);
const js = againstPath ? await import(pathToFileURL(path.resolve(againstPath)).href) : null;
const ALLOWED = 'throws {"name":"TypeError","kind":null}'; // Rust's refusal of a list sent as text
const allowed = {};
let checkedAgainstJs = 0;
let breaksNow = [];
const recorded = fs.existsSync(RECORDED) ? JSON.parse(fs.readFileSync(RECORDED, 'utf8')) : { seeds: {} };
const bytes = fs.readFileSync(wasmPath);
let engine = await startEngine(bytes);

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
        return e?.stopped ? `stopped ${e.message}` : thrown(e);
    }
}

/** A short fingerprint of some text: 48 bits of its SHA-256, in base64. */
const fingerprint = (text) => createHash('sha256').update(text).digest('base64').slice(0, 8);

const differences = [];
const asked = Object.fromEntries(QUESTIONS.map((q) => [q, 0]));
let total = 0;
let broken = 0;

/** A difference, shown from a little before where the two answers part. */
function difference(where, question, args, want, rust) {
    let i = 0;
    while (i < want.length && want[i] === rust[i]) i++;
    const from = Math.max(0, i - 300);
    const cut = (text) => `${from ? '…' : ''}${text.slice(from, i + 300)}${text.length > i + 300 ? '…' : ''}`;
    return { where, question, args: args.length > 2000 ? `${args.slice(0, 2000)}…` : args, want: cut(want), rust: cut(rust) };
}

const BROKE = Symbol('the engine stopped');

/**
 * One center's questions and answers, as they are asked: `asks` is every question with what it was
 * asked about, when that comes from the center alone (not from an answer); `answers` each question's
 * answers in turn, with what it was asked about when that came from an answer; both written out whole
 * for the fingerprints.
 */
function sheet() {
    return { asks: [], answers: Object.fromEntries(QUESTIONS.map((q) => [q, []])), shown: Object.fromEntries(QUESTIONS.map((q) => [q, []])) };
}

/**
 * Asks Rust one question and gives back its answer (undefined when it threw); `held` is the token for the
 * records when one argument is them; `fromAnswer` when an argument is an earlier answer.
 */
function compare(where, page, question, args, held, fromAnswer = false) {
    asked[question]++;
    total++;
    let answer;
    const have = outcome(() => (answer = engine.ask(question, ...args.map((a, i) => (held && i === held.at ? held.token : a)))));
    const written = encode(args);
    if (fromAnswer) page.answers[question].push(`${written} -> ${have}`);
    else {
        page.asks.push(`${question}(${written})`);
        page.answers[question].push(have);
    }
    if (page.shown[question].length < 3) page.shown[question].push(`${question}(${written.length > 600 ? `${written.slice(0, 600)}…` : written})\n    ${have.length > 600 ? `${have.slice(0, 600)}…` : have}`);
    if (js) {
        const want = outcome(() => js[question](...args));
        checkedAgainstJs++;
        if (want !== have) {
            // Misshapen records: a list sent as text, which Rust refuses (cases/README.md).
            if (breaksNow.length && breaksNow.every((b) => b === 'listAsText') && have === ALLOWED) allowed[question] = (allowed[question] ?? 0) + 1;
            else differences.push({ ...difference(where, question, written, want, have), expected: 'JavaScript' });
        }
    }
    if (have.startsWith('stopped')) {
        broken++;
        differences.push({ where, question, args: written.slice(0, 2000), expected: 'Expected', want: 'an answer or a refusal', rust: have });
        // A fresh engine for the next center; this one's questions end here.
        engine = startEngineNow(new WebAssembly.Module(bytes));
        throw BROKE;
    }
    return answer;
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
        if (want !== have) differences.push({ ...difference(`case ${file}: ${c.name}`, c.ask, '', want, have), expected: 'The case file' });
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
const lines = {};
const drifted = [];
const changed = [];
let checkedCenters = 0;

for (const seed of seeds) {
    const rc = randomFrom(seed); // the centers
    const r = randomFrom((seed ^ 0x9e3779b9) >>> 0); // the questions asked about them
    for (let n = 0; n < centers; n++) {
        // The choices made about this center's answers: its own stream, which never moves r or another center's.
        const ra = randomFrom(createHash('sha256').update(`${seed} ${n}`).digest().readUInt32LE(0));
        const first = rc.pick(STARTS);
        const data = centerFrom(rc, first, DAYS);
        const breaks = rc.chance(0.1) ? misshape(rc, data) : [];
        if (breaks.length) misshapen++;
        breaksNow = breaks;
        const where = `seed ${seed}, center ${n}${breaks.length ? ` (misshapen: ${breaks.join(', ')})` : ''}`;
        const page = sheet();
        try {
            const token = engine.hold(data);
            const withData = (at) => ({ at, token });
            const ask = (question, args, held) => compare(where, page, question, args, held);
            const askAbout = (question, args, held) => compare(where, page, question, args, held, true);
            const list = (key) => (Array.isArray(data[key]) ? data[key].filter((x) => x && typeof x === 'object') : []);
            const specialDays = Array.isArray(data.center?.specialDays) ? data.center.specialDays.filter((x) => x && typeof x === 'object') : [];
            const busy = list('absences').map((a) => a.date);
            const dates = Array.from({ length: 3 }, () => (r.chance(0.03) ? r.pick(['2026-02-30', 'soon', '2026-12-6', undefined]) : busy.length && r.chance(0.5) ? r.pick(busy) : dateFrom(first, DAYS, r)));
            for (const date of dates) {
                const plan = ask('planDay', [data, date], withData(0));
                ask('usualDay', [data, date], withData(0));
                ask('usualRoomBlocks', [data, date], withData(0));
                if (plan) {
                    askAbout('dayStatus', [plan]);
                    // Now and then without the records, as a screen may ask about a problem that needs none.
                    for (const p of plan.problems.slice(0, 6)) {
                        if (ra.chance(0.1)) askAbout('problemSubjects', [p, undefined]);
                        else askAbout('problemSubjects', [p, data], withData(1));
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
                    const options = ask('coverOptions', [data, date, place, start, end], withData(0));
                    if (options) {
                        for (const o of options) {
                            for (const f of o.facts) tally(`status ${f.status}`);
                            for (const e of o.effects) tally(`effect ${e.kind}`);
                        }
                        askAbout('groupCoverOptions', [options]);
                        for (const o of options.slice(0, 3)) askAbout('coverGroupOf', [o.facts]);
                        // R41: who could go in, asked only of a stretch the rules answered (so it is asked about an
                        // answer, and what each center was asked stays as recorded before it was added).
                        const could = askAbout('couldGoIn', [data, date, place, start, end], withData(0));
                        if (could) askAbout('groupCouldGoIn', [could]);
                    }
                }
                const absent = list('absences').filter((a) => a.date === date).map((a) => a.teacherId);
                const teachers = list('teachers');
                const teacherId = absent.length && r.chance(0.8) ? r.pick(absent) : teachers.length ? r.pick(teachers).id : 't0';
                const standIn = {};
                for (const q of ['standInPieces', 'standInOptions', 'standInCovers', 'standInBlockIds', 'absentAllDay']) standIn[q] = ask(q, [data, date, teacherId], withData(0));
                const { pieces, options } = standIn.standInOptions ?? {};
                if (pieces && options) {
                    for (const p of pieces) if (p.programId) tally('piece in a program');
                    for (const o of options) {
                        for (const m of o.misses) tally(`misses ${m.why}`);
                        if (o.out?.length) tally('stand-in out themself');
                    }
                    askAbout('groupStandInOptions', [options]);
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
            // R45: a cycle drawn from this center's own stream (so nothing else asked moves), some of its values
            // ones Kvell never saves, and a week numbered on one of its days or none; asked of each of its days.
            const cycle = {
                ...(typeof data.center === 'object' ? data.center : {}),
                cycleWeeks: ra.pick([1, 2, 3, 4, 8, 0, 9, 2.5, '3', null]),
                weekMarks: ra.chance(0.7) ? [{ date: ra.pick(dates), week: ra.pick([1, 2, 3, 9]) }] : ra.pick([[], `${ra.pick(dates)}:2`, 'soon'])
            };
            askAbout('cycleWeeks', [cycle]);
            for (const date of dates) askAbout('weekOfCycle', [cycle, date]);
            // R46: each of a few of its teachers' usual hours on each of its days.
            for (const t of list('teachers').slice(0, 6)) for (const date of dates) askAbout('usualHours', [data, t?.id, date], withData(0));
            // T8: the same teachers asked all at once, plus one not there, recorded so a later change shows
            // (scripts/engineering/invariants.test.js checks the answers are usualHours' own).
            for (const date of dates) askAbout('usualHoursOf', [data, [...list('teachers').slice(0, 6).map((t) => t?.id), 'nobody'], date], withData(0));
            // R47: a few requests of its teachers against its days, with notice, the room note and no-new-time-off days drawn from
            // this center's own stream, some of them values Kvell never saves; one center in four, the records sent whole.
            if (n % 4 === 0) {
                const marks = specialDays.map((d) => (d && typeof d === 'object' && ra.chance(0.5) ? { ...d, noNewTimeOff: true } : d));
                const asking = {
                    ...data,
                    center: { ...(typeof data.center === 'object' ? data.center : {}), specialDays: marks, noticeHours: ra.pick([null, 0, 24, 30, 72, '48', -5, 2.5]), noteRoomOut: ra.pick([true, false, 'yes']) }
                };
                for (const t of list('teachers').slice(0, 4)) {
                    const day = ra.pick(dates);
                    const request = { teacherId: ra.chance(0.9) ? t?.id : null, startDate: ra.chance(0.95) ? day : 'soon', endDate: ra.pick([null, ra.pick(dates), dateFrom(first, 70, ra)]), start: ra.pick([null, '09:00', '13:30', 'noon']), end: ra.pick([null, '15:00', '11:00']), sick: ra.chance(0.3) };
                    const sent = ra.pick([null, { date: ra.pick(dates), time: ra.pick(['08:00', '17:45', 'late']) }]);
                    askAbout('requestChecks', [asking, request, sent]);
                }
            }
            // R60: everyone's hours on each of its days.
            for (const date of dates) askAbout('dayHours', [data, date], withData(0));
            engine.release(token);
        } catch (e) {
            if (e !== BROKE) throw e;
        }
        // The center's fingerprints: what it was asked, then each question's answers.
        const line = [fingerprint(page.asks.join('\n')), ...QUESTIONS.map((q) => fingerprint(page.answers[q].join('\n')))].join(' ');
        const kept = recorded.seeds[seed]?.[n];
        if (record) (lines[seed] ??= []).push(line);
        if (kept && kept !== line) {
            const [askedThen, ...answeredThen] = kept.split(' ');
            const [askedNow, ...answeredNow] = line.split(' ');
            if (askedThen !== askedNow) drifted.push(where);
            else for (const [i, q] of QUESTIONS.entries()) if (answeredThen[i] !== answeredNow[i]) changed.push({ where, question: q, shown: page.shown[q] });
        }
        if (kept) checkedCenters++;
    }
}

const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(`${cases} cases through the WebAssembly build; ${centers * seeds.length} random centers (${misshapen} misshapen), ${total} questions in ${seconds}s.`);
console.log(`Asked: ${Object.entries(asked).map(([q, n]) => `${q} ${n}`).join(', ')}`);
console.log(`Came up: ${Object.entries(seen).map(([k, n]) => `${k} ${n}`).join(', ')}`);
const unasked = QUESTIONS.filter((q) => !asked[q]);
if (engine.heldCount() !== 0) differences.push({ where: 'memory', question: 'release', args: '', want: '0 held', rust: `${engine.heldCount()} held` });
if (unasked.length) differences.push({ where: 'coverage', question: unasked.join(', '), args: '', want: 'asked', rust: 'never asked' });
const rare = Object.entries(seen).filter(([, n]) => n < 20);
if (centers * seeds.length >= 500 && rare.length) differences.push({ where: 'the made-up centers', question: rare.map(([k]) => k).join(', '), args: '', want: 'at least 20 times', rust: rare.map(([, n]) => n).join(', ') });
if (broken) console.log(`${broken} questions stopped the engine.`);
if (js) console.log(`${checkedAgainstJs} answers checked against the rules in JavaScript (${path.basename(againstPath)}): ${differences.length} differences; lists sent as text that Rust refused (allowed): ${Object.entries(allowed).map(([q, k]) => `${q} ${k}`).join(', ') || 'none'}.`);
const recordedSeeds = seeds.filter((seed) => recorded.seeds[seed]);
if (recordedSeeds.length) console.log(`${checkedCenters} centers of seeds ${recordedSeeds.join(', ')} compared with the recorded answers.`);
// A question added at the end of the list (R41's couldGoIn) is a new answer at every center, not other questions asked.
if (recordedSeeds.length && JSON.stringify(recorded.questions) !== JSON.stringify(QUESTIONS.slice(0, recorded.questions.length))) drifted.push('the list of questions');
// Every center and question whose answers changed, and every center asked otherwise, in full.
if (changed.length) {
    console.log(`\nAnswers that differ from the recording: ${changed.length}`);
    for (const c of changed) console.log(`  ${c.where}: ${c.question}`);
}
if (drifted.length) {
    console.log(`\nCenters asked other questions than were recorded: ${drifted.length}`);
    for (const w of drifted) console.log(`  ${w}`);
}
if (record) {
    if (differences.length) console.log('\nNot recorded: the run failed (below).');
    else if (drifted.length) {
        console.log('\nNot recorded, even with --accept-changes: the questions asked differ from the recording (listed above). centers.mjs or compare.mjs changed what they ask; put them back, then record.');
        process.exit(1);
    } else if (changed.length && !acceptChanges) {
        console.log('\nNot recorded: answers differ from the recording (listed above). If every one is a change meant to the rules, record with --accept-changes too, and say in the pull request which answers changed and why.');
        process.exit(1);
    } else {
        const file = {
            about: "Fingerprints of the rules' answers about random made-up centers (compare.mjs says how they are read and when they may be recorded again). Each line is one center: what it was asked, then each question's answers in the order of scripts/coverCases/questions.js.",
            questions: QUESTIONS,
            seeds: { ...recorded.seeds, ...lines }
        };
        fs.writeFileSync(RECORDED, `${JSON.stringify(file, null, 0).replace(/("seeds":\{|\],)/g, '$1\n')}\n`);
        console.log(`Recorded ${Object.values(lines).reduce((t, l) => t + l.length, 0)} centers: ${path.relative(root, RECORDED)}.`);
        if (changed.length) console.log(`Accepted ${changed.length} changed answers, at ${new Set(changed.map((c) => c.where)).size} centers (listed above): say in the pull request which and why.`);
        else console.log('No answers changed.');
        process.exit(0);
    }
} else if (drifted.length) {
    differences.push({ where: drifted.slice(0, 5).join('; '), question: 'what was asked', args: '', want: 'the questions recorded', rust: `other questions (${drifted.length} centers): centers.mjs or compare.mjs changed what they ask, and the recording can no longer say anything; put them back` });
}
if (!record) for (const c of changed) differences.push({ where: c.where, question: c.question, args: '', expected: 'Recorded', want: 'other answers (only their fingerprint is kept)', rust: `\n    ${c.shown.join('\n    ')}` });
if (differences.length) {
    for (const d of differences.slice(0, 10)) console.log(`\n${d.where}: ${d.question}(${d.args})\n  ${d.expected ?? 'Expected'}: ${d.want}\n  Rust:       ${d.rust}`);
    console.log(`\n${differences.length} differences. Run again with:`);
    for (const seed of seeds) console.log(`  ${rerun(seed)}`);
    process.exit(1);
}
console.log('No differences.');
