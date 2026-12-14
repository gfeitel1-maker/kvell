/**
 * The rules' one doorway (docs/rules.md, the COVER part of the protocol). Every screen and the
 * connector ask Kvell's rules through here, never the rules themselves. The rules are written once, in
 * Rust (core/engine), and built as WebAssembly (the static resource kvellRules); this module starts
 * them and asks them (through kvellEngine, the page's side of the WebAssembly), so every part (Salesforce,
 * the preview, Windows, Cloudflare, the connector) runs the same rules.
 *
 * Loading: `rulesReady()` answers a promise that settles once the rules can be asked. The frame
 * (kvellSalesforceApp: Salesforce, Windows, Cloudflare) draws no screen until it has, and the preview
 * waits for it before it builds anything, so it has settled before the first screen draws (ACT-1);
 * after that every rule below answers at once, as a plain function call. Where the static resource is
 * an address (a browser), the rules are fetched, compiled and started here, once, starting as this
 * module loads, within 30 seconds or refused in plain words (COULD_NOT_LOAD: rulesReady() rejects, and
 * asked again it tries again); where it is the rules already compiled (Node: Jest and the connector,
 * core/engine/wasm/compiled.js), they start at once. A rule asked before then is a mistake in the
 * caller, and throws.
 *
 * What a call copies: a call into the WebAssembly copies what it is given across, and its answer back.
 * So the questions about a center's records (`data`, docs/data.md "Rules input") are few and large,
 * each answering a whole question a screen asks. A data set is never changed in place (a change makes
 * a new one), so the records are copied across once per data set (`hold`) and each later question
 * about them copies only its own arguments. The last few data sets asked about stay held; an older one
 * is let go (the rules free its memory) and held again if it is asked about again. Answers the screens
 * share are kept per data set: a day's plan, its usual room blocks and usual day, the next open day,
 * a stretch's cover (these three frozen all through), a stand-in's answer, and
 * `teachersAsOf`'s records (the same object when nobody's day has come). An answer's day status is
 * kept per plan. Inside the rules each question works its day out afresh (ACT-15 says what that
 * allows).
 *
 * If the WebAssembly fails during a call (a trap: a mistake in the rules), whether a question or the
 * records being copied in or let go, that call throws an error marked `stopped`, and the rules are
 * started again for the next one; held data sets are held again as they are asked about. A question
 * asked before the rules can answer throws an error marked `notReady`. Neither says anything about
 * the records (coverageHeld never takes them for a day that can't be planned). The screens are drawn
 * again once the rules are back, whether they started again at once or the waiting way (`onRulesBack`).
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
import { startEngine, startEngineNow, compareNames } from 'c/kvellEngine';

export { compareNames };

/** R36: the repeats a usual block may have (a retired one is read as everyFewWeeks says). */
export const REPEATS = Object.freeze(['weekly', 'dates']);

// ---------- starting the rules ----------

/** ACT-1: what a page says of rules it couldn't load, whatever stopped them (Try again fetches them again). */
const COULD_NOT_LOAD = "Kvell couldn't load its rules. Check the connection and try again.";
const LOAD_WITHIN = 30_000; // ms: a download that hangs is given up, so the page offers Try again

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
        try {
            engine = startEngineNow(compiled);
        } catch {
            engine = await startEngine(compiled); // a page that may not start a module at once
        }
        return;
    }
    // In a browser: fetched, compiled and started within LOAD_WITHIN, or said in plain words. A refused
    // answer, the network failing, and the WebAssembly not compiling or not starting are said alike.
    try {
        engine = await within(LOAD_WITHIN, fetchAndStart());
    } catch (e) {
        throw new Error(COULD_NOT_LOAD, { cause: e });
    }
}

async function fetchAndStart() {
    const answer = await fetch(RULES);
    if (!answer.ok) throw new Error(`The rules were refused (${answer.status}).`);
    compiled = await WebAssembly.compile(await answer.arrayBuffer());
    return startEngine(compiled);
}

/** `work`'s answer, or a refusal once `ms` have passed without one. */
function within(ms, work) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`The rules took longer than ${ms / 1000} seconds.`)), ms);
        work.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (e) => {
                clearTimeout(timer);
                reject(e);
            }
        );
    });
}

// Start as soon as this module loads, so the rules are on their way while the records are read.
// A failure here is said to whoever waits for rulesReady(), not left unheard.
rulesReady().catch(() => {});

let restarting = null; // the waiting start after a failure, while it runs: never two at once
const listeners = new Set(); // the screens drawn again once the rules are back after a failure
let telling = false; // while they are told: a failure then is never told again, so it can't loop
let toTell = false; // a telling waiting for the drawing under way to end

/**
 * ACT-2: `draw` is called once the rules are back after a failure, so a screen that said the rules
 * had stopped is drawn again: a moment after they started again at once (when the drawing that met
 * the failure has ended), or once a waiting start (below) has them back. Not for a start a screen's
 * own drawing after such a call needed: records that make the rules fail every time are said once,
 * not in a loop. Each screen's drawing is its own: one that fails stops no other. Answers a function
 * that stops it (for a screen gone).
 */
export function onRulesBack(draw) {
    listeners.add(draw);
    return () => listeners.delete(draw);
}

function tell() {
    telling = true;
    try {
        for (const draw of [...listeners]) {
            try {
                draw();
            } catch {
                // That screen says what it can; the others are drawn all the same.
            }
        }
    } finally {
        telling = false;
    }
}

/** After the WebAssembly failed, the rules again, for the next question. */
function restart() {
    held.length = 0;
    engine = null;
    if (restarting) return;
    const told = !telling;
    try {
        engine = startEngineNow(compiled);
        // Started at once: the screens are drawn again once the drawing that met the failure ends.
        if (told && !toTell) {
            toTell = true;
            Promise.resolve().then(() => {
                toTell = false;
                tell();
            });
        }
    } catch {
        // A page that may not start a module at once: start it the waiting way. Until it has, a
        // question says the rules aren't ready; rulesReady() waits for it.
        restarting = startEngine(compiled)
            .then((started) => {
                engine = started;
            })
            .catch(() => {
                // Not started: the next failure, or rulesReady(), tries again from the start.
            })
            .finally(() => {
                restarting = null;
            });
        ready = restarting.then(() => {
            if (!engine) throw new Error('Kvell’s rules could not be started again.');
            if (told) tell();
        });
        ready.catch(() => {
            ready = null;
        });
    }
}

/** What a question asked before the rules can answer throws: never an answer about the records. */
function notReady() {
    return Object.assign(new Error('Kvell’s rules are not ready: wait for rulesReady() before the first screen draws.'), { notReady: true });
}

/** A call into the rules: if the WebAssembly failed during it, it throws and the rules start again. */
function guarded(work) {
    try {
        return work();
    } catch (e) {
        if (e?.stopped) restart();
        throw e;
    }
}

/** Asks the rules one question. */
function ask(question, ...args) {
    if (!engine) throw notReady();
    return guarded(() => engine.ask(question, ...args));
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
    if (!engine) throw notReady();
    const token = guarded(() => engine.hold(data));
    held.push({ data, token });
    while (held.length > HOLD) {
        const { token: old } = held.shift();
        guarded(() => engine.release(old));
    }
    return token;
}

/** Asks about a data set: its records held, then the question. */
function askAbout(question, data, ...rest) {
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

/** An answer every screen shares, frozen all through, so no screen can change it for the others. */
function frozen(x) {
    if (x && typeof x === 'object' && !Object.isFrozen(x)) {
        for (const v of Object.values(x)) frozen(v);
        Object.freeze(x);
    }
    return x;
}

export function planDay(data, date) {
    return kept(data, 'planDay', [date], () => askAbout('planDay', data, date));
}

export function usualRoomBlocks(data, date) {
    return kept(data, 'usualRoomBlocks', [date], () => frozen(askAbout('usualRoomBlocks', data, date)));
}

export function usualDay(data, date) {
    return kept(data, 'usualDay', [date], () => frozen(askAbout('usualDay', data, date)));
}

export function nextOpenDay(data, date) {
    return kept(data, 'nextOpenDay', [date], () => askAbout('nextOpenDay', data, date));
}

export function programWhere(data, program) {
    return askAbout('programWhere', data, program);
}

export function problemSubjects(problem, data) {
    return ask('problemSubjects', problem, records(data));
}

/**
 * R14, R11: cover for a stretch in one call: { refused, options }, where refused is the rules' refusal
 * (coverRefusal; null when they answer) and options who could cover (coverOptions; none when refused).
 * A refused stretch is said here, never thrown. One question works the day out once: coverOptions
 * refuses with a CoverRefused whose kind is coverRefusal's answer (kvellRules.test.js holds the two
 * alike). Kept per data set, date and stretch, shared and frozen all through.
 */
export function coverFor(data, date, placeId, start, end) {
    return kept(data, 'coverFor', [date, placeId, start, end], () => {
        try {
            return frozen({ refused: null, options: askAbout('coverOptions', data, date, placeId, start, end) });
        } catch (e) {
            if (e?.name === 'CoverRefused') return frozen({ refused: e.kind, options: [] });
            throw e;
        }
    });
}

/**
 * R38 (D163): everything about putting one person in an absent teacher's place on a date, in one call:
 * { allDay (absentAllDay), covers (standInCovers), pieces and options (standInOptions, asked once for
 * both), blockIds (standInBlockIds) }. Asked again for the same data set, date and teacher it is the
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
        // standInOptions answers the pieces with the options: one question, whichever is read first.
        let both = null;
        const withPieces = () => (both ??= askAbout('standInOptions', data, date, teacherId));
        Object.defineProperties(answer, {
            pieces: later(() => withPieces().pieces),
            blockIds: later(() => askAbout('standInBlockIds', data, date, teacherId)),
            options: later(() => withPieces().options)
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
    // No records yet (a screen drawn before the first load): nothing to change, so nothing to ask, and
    // a screen may draw before the rules are ready (the rules answer the same, held by the doorway's tests).
    if (data === undefined || data === null) return data;
    if (typeof data !== 'object') return ask('teachersAsOf', data, today);
    const before = asOfKept.get(data);
    if (before && before.today === today) return before.out;
    let answer;
    try {
        answer = askAbout('teachersAsOf', data, today);
    } catch (e) {
        // The rules down for a moment (starting again after a failure): what they last said of these
        // records, or the records as held, so a screen still draws; nothing is kept, and the screens
        // are drawn again once the rules are back (onRulesBack).
        if (e?.notReady || e?.stopped) return before ? before.out : data;
        throw e;
    }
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
