/**
 * The rules' one doorway (docs/rules.md, the COVER part of the protocol). Every screen and the
 * connector ask Kvell's rules through here, never the rules themselves. The rules are written once, in
 * Rust (core/engine), and built as WebAssembly (the static resource kvellRules); this module starts
 * them and asks them (through kvellEngine, the page's side of the WebAssembly), so every part (Salesforce,
 * the preview, Windows, Cloudflare, the connector) runs the same rules.
 *
 * Loading: `rulesReady()` answers a promise that settles once the rules can be asked. The frame
 * waits for it with the first read of the records, and the preview before it builds anything, so it
 * has settled before the first screen draws; after that every rule below answers at once, as a plain
 * function call. Where the static resource is an address (a browser), the rules are fetched, compiled
 * and started here, once, starting as this module loads; where it is the rules already compiled
 * (Node: Jest and the connector, core/engine/wasm/compiled.js), they start at once. A rule asked
 * before then is a mistake in the caller, and throws.
 *
 * What a call copies: a call into the WebAssembly copies what it is given across, and its answer back.
 * So the questions about a center's records (`data`, docs/data.md "Rules input") are few and large,
 * each answering a whole question a screen asks. A data set is never changed in place (a change makes
 * a new one), so the records are copied across once per data set (`hold`) and each later question
 * about them copies only its own arguments. The last few data sets asked about stay held; an older one
 * is let go (the rules free its memory) and held again if it is asked about again. Answers the screens
 * share are kept per data set, as the rules in JavaScript kept them: a day's plan, its usual room
 * blocks and usual day, a stand-in's answer, and `teachersAsOf`'s records (the same object when
 * nobody's day has come). An answer's day status is kept per plan.
 *
 * If the WebAssembly fails during a call (a trap: a mistake in the rules), that call throws, and the
 * rules are started again for the next one; held data sets are held again as they are asked about.
 *
 * The large calls, given the records:
 * - planDay(data, date): a day planned (R1 to R38);
 * - coverFor(data, date, placeId, start, end): cover for a stretch, { refused, options } (R14, R11);
 * - standInFor(data, date, teacherId): one person in an absent teacher's place, { allDay, covers,
 *   pieces, blockIds, options } (R38), its last three worked out only when read;
 * - and for screens looking about a day: nextOpenDay, usualDay, usualRoomBlocks, teachersAsOf,
 *   problemSubjects, programWhere.
 * The small calls:
 * - an answer's: dayStatus(plan), and the cover and stand-in lists in Assign cover's groups
 *   (groupCoverOptions, groupStandInOptions);
 * - one record's: activeOn, blockAppliesOn, isAvailability, blocksMeet, repeatOf, REPEATS, datesOf,
 *   everyFewWeeks, repeatLanding, specialDaysOn, specialDayDates, programDayOccurs, programDayDates,
 *   openWeekdays, isOpenOn, whyClosed, isUsableRatio, compareNames, coverPlaceId.
 * Each is the question of the same name in the rules (core/engine/rules/src/lib.rs), pinned by the
 * rules' cases (core/engine/rules/cases). Two are answered on this side, from what the rules are given:
 * compareNames is the names order the rules ask the page for (R35, kvellEngine), and REPEATS the
 * repeats a usual block may have (R36), held to the rules by the doorway's tests.
 */
import RULES from '@salesforce/resourceUrl/kvellRules';
import { startEngine, startEngineNow, compareNames, CoverRefused } from 'c/kvellEngine';

export { compareNames, CoverRefused };

/** R36: the repeats a usual block may have (a retired one is read as everyFewWeeks says). */
export const REPEATS = Object.freeze(['weekly', 'dates']);

// ---------- starting the rules ----------

let compiled = null; // the WebAssembly module, kept to start the rules again
let engine = null;
let ready = null;

/** Settles once the rules can be asked; call it before the first screen draws. */
export function rulesReady() {
    if (!ready) {
        ready = start().catch((e) => {
            ready = null; // a later call tries again (the network may be back)
            throw e;
        });
    }
    return ready;
}

async function start() {
    if (engine) return;
    if (typeof WebAssembly !== 'undefined' && RULES instanceof WebAssembly.Module) {
        compiled = RULES;
        engine = startEngineNow(compiled);
        return;
    }
    const answer = await fetch(RULES);
    if (!answer.ok) throw new Error(`Kvell's rules could not be loaded (${answer.status}).`);
    compiled = await WebAssembly.compile(await answer.arrayBuffer());
    engine = await startEngine(compiled);
}

// Start as soon as this module loads, so the rules are on their way while the records are read.
// A failure here is said to whoever waits for rulesReady(), not left unheard.
rulesReady().catch(() => {});

/** After the WebAssembly failed, the rules again, for the next question. */
function restart() {
    held.length = 0;
    engine = null;
    try {
        engine = startEngineNow(compiled);
    } catch {
        // A page that may not start a module at once: start it the waiting way.
        ready = null;
        startEngine(compiled).then((started) => {
            engine = started;
        });
    }
}

/** Asks the rules one question. */
function ask(question, ...args) {
    if (!engine) throw new Error('Kvell’s rules are not ready: wait for rulesReady() before the first screen draws.');
    try {
        return engine.ask(question, ...args);
    } catch (e) {
        if (e?.stopped) restart();
        throw e;
    }
}

// ---------- the records, copied across once per data set ----------

const HOLD = 4; // data sets held at once: a screen's records, its records as of today, and one or two before
const held = []; // [{ data, token }], the latest last

/** The token standing for `data` in the rules, holding it if it isn't yet; anything not a record goes as it is. */
function records(data) {
    if (data === null || typeof data !== 'object') return data;
    const at = held.findIndex((h) => h.data === data);
    if (at >= 0) {
        const [h] = held.splice(at, 1);
        held.push(h);
        return h.token;
    }
    const token = engine ? engine.hold(data) : data;
    if (token === data) return data;
    held.push({ data, token });
    while (held.length > HOLD) engine.release(held.shift().token);
    return token;
}

/** Asks about a data set: its records held, then the question. */
function askAbout(question, data, ...rest) {
    if (!engine) return ask(question, data, ...rest); // says the rules aren't ready
    return ask(question, records(data), ...rest);
}

// Answers kept per data set (a WeakMap: they go when the data set does), by question and arguments.
const keptByData = new WeakMap();

function kept(data, question, rest, work) {
    if (data === null || typeof data !== 'object') return work();
    let answers = keptByData.get(data);
    if (!answers) keptByData.set(data, (answers = new Map()));
    const key = JSON.stringify([question, ...rest]);
    if (!answers.has(key)) answers.set(key, work()); // a throw is never kept: it throws again
    return answers.get(key);
}

// ---------- the large calls ----------

export function planDay(data, date) {
    return kept(data, 'planDay', [date], () => askAbout('planDay', data, date));
}

/** An answer every screen shares, frozen all through, so no screen can change it for the others. */
function frozen(x) {
    if (x && typeof x === 'object' && !Object.isFrozen(x)) {
        for (const v of Object.values(x)) frozen(v);
        Object.freeze(x);
    }
    return x;
}

export function usualRoomBlocks(data, date) {
    return kept(data, 'usualRoomBlocks', [date], () => frozen(askAbout('usualRoomBlocks', data, date)));
}

export function usualDay(data, date) {
    return kept(data, 'usualDay', [date], () => frozen(askAbout('usualDay', data, date)));
}

export function nextOpenDay(data, date) {
    return askAbout('nextOpenDay', data, date);
}

export function programWhere(data, program) {
    return askAbout('programWhere', data, program);
}

export function problemSubjects(problem, data) {
    if (!engine) return ask('problemSubjects', problem, data);
    return ask('problemSubjects', problem, records(data));
}

/**
 * R14, R11: cover for a stretch in one call: { refused, options }, where refused is the rules' refusal
 * (coverRefusal; null when they answer) and options who could cover (coverOptions; none when refused).
 * A refused stretch is said here, never thrown.
 */
export function coverFor(data, date, placeId, start, end) {
    const refused = askAbout('coverRefusal', data, date, placeId, start, end);
    return { refused, options: refused ? [] : askAbout('coverOptions', data, date, placeId, start, end) };
}

/**
 * R38 (D163): everything about putting one person in an absent teacher's place on a date, in one call:
 * { allDay (absentAllDay), covers (standInCovers), pieces (standInPieces), blockIds (standInBlockIds),
 * options (standInOptions' options) }. Asked again for the same data set, date and teacher it is the
 * same answer, shared: nobody changes it. The pieces, block ids and options are worked out the first
 * time they are read, so a screen that only asks who is in their place (Today, for every absent
 * teacher) plans nothing more.
 */
export function standInFor(data, date, teacherId) {
    return kept(data, 'standInFor', [date, teacherId], () => {
        const later = (work) => {
            let value;
            let done = false;
            // Kept only once worked out: a day the rules can't plan throws again on every read.
            return {
                enumerable: true,
                get: () => {
                    if (!done) {
                        value = work();
                        done = true;
                    }
                    return value;
                }
            };
        };
        const answer = { allDay: askAbout('absentAllDay', data, date, teacherId), covers: askAbout('standInCovers', data, date, teacherId) };
        Object.defineProperties(answer, {
            pieces: later(() => askAbout('standInPieces', data, date, teacherId)),
            blockIds: later(() => askAbout('standInBlockIds', data, date, teacherId)),
            options: later(() => askAbout('standInOptions', data, date, teacherId).options)
        });
        return answer;
    });
}

/**
 * R5: the records with each teacher inactive from their `inactiveFrom` on, as of `today`. The rules
 * say who that is; here the answer is made of the records' own objects, so it is the same object when
 * nobody's day has come (nothing is planned again needlessly), and each teacher not changed is the
 * same record.
 */
const asOfKept = new WeakMap();
export function teachersAsOf(data, today) {
    if (data === null || typeof data !== 'object') return ask('teachersAsOf', data, today);
    const before = asOfKept.get(data);
    if (before && before.today === today) return before.out;
    const answer = askAbout('teachersAsOf', data, today);
    const mine = Array.isArray(data.teachers) ? data.teachers : null;
    const theirs = Array.isArray(answer?.teachers) ? answer.teachers : null;
    let out = answer;
    if (mine && theirs && mine.length === theirs.length) {
        const changed = (t, i) => theirs[i]?.active === false && t?.active !== false;
        out = mine.some(changed) ? { ...data, teachers: mine.map((t, i) => (changed(t, i) ? { ...t, active: false } : t)) } : data;
    } else if (!mine && !theirs) {
        out = data;
    }
    asOfKept.set(data, { today, out });
    return out;
}

// ---------- the small calls ----------

const statusKept = new WeakMap();
/** R34, R30: a day's status from its plan: 'open', 'closed' or 'programsOnly'. Kept per plan. */
export function dayStatus(plan) {
    if (plan === null || typeof plan !== 'object') return ask('dayStatus', plan);
    if (!statusKept.has(plan)) statusKept.set(plan, ask('dayStatus', plan));
    return statusKept.get(plan);
}

export const groupCoverOptions = (options, order) => ask('groupCoverOptions', options, order);
export const groupStandInOptions = (options) => ask('groupStandInOptions', options);
export const activeOn = (teacher, date) => ask('activeOn', teacher, date);
export const blockAppliesOn = (block, date) => ask('blockAppliesOn', block, date);
export const isAvailability = (block) => ask('isAvailability', block);
export const blocksMeet = (a, b) => ask('blocksMeet', a, b);
export const repeatOf = (block) => ask('repeatOf', block);
export const datesOf = (block) => ask('datesOf', block);
export const everyFewWeeks = (block) => ask('everyFewWeeks', block);
export const repeatLanding = (block) => ask('repeatLanding', block);
export const specialDaysOn = (specialDays, date) => ask('specialDaysOn', specialDays, date);
export const specialDayDates = (specialDay, from, to) => ask('specialDayDates', specialDay, from, to);
export const programDayOccurs = (programDay, date) => ask('programDayOccurs', programDay, date);
export const programDayDates = (programDay, from, to) => ask('programDayDates', programDay, from, to);
export const openWeekdays = (center) => ask('openWeekdays', center);
export const isOpenOn = (center, date) => ask('isOpenOn', center, date);
export const whyClosed = (center, date) => ask('whyClosed', center, date);
export const isUsableRatio = (childrenPerTeacher) => ask('isUsableRatio', childrenPerTeacher);
export const coverPlaceId = (cover) => ask('coverPlaceId', cover);
