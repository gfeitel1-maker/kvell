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
 * a stretch's cover, a stand-in's answer (each answer from the rules frozen all through, a stand-in's
 * parts as they are first read, so no screen can change one for the others), and `teachersAsOf`'s
 * records (the same object when nobody's day has come: the records' own, read-only by their type). An
 * answer's day status is kept per plan. Inside the rules each question works its day out afresh
 * (ACT-15 says what that allows).
 *
 * If the WebAssembly fails during a call (a trap: a mistake in the rules), whether a question or the
 * records being copied in or let go, that call throws an error marked `stopped`, and the rules are
 * started again for the next one; held data sets are held again as they are asked about. A question
 * asked before the rules can answer throws an error marked `notReady`. Neither says anything about
 * the records (coverageHeld never takes them for a day that can't be planned). The screens are drawn
 * again once the rules are back, whether they started again at once or the waiting way (`onRulesBack`).
 *
 * The large calls, given the records:
 * - planDay(data, date): a day planned (R1 to R39);
 * - coverFor(data, date, placeId, start, end): cover for a stretch, { refused, options } (R14, R11);
 * - standInFor(data, date, teacherId): someone in an absent teacher's place, { allDay, covers,
 *   pieces, blockIds, options, shifts, byShift } (R38, R40), all but the first two worked out only when read;
 * - couldGoIn(data, date, placeId, start, end): who could go in to a gap, everyone with their facts (R41);
 * - and for screens looking about a day: nextOpenDay, usualDay, usualHours, usualHoursOf (several teachers at once), usualRoomBlocks, teachersAsOf, requestChecks (R47),
 *   problemSubjects, programWhere, dayHours (R60, hours for payroll).
 * The small calls:
 * - an answer's: dayStatus(plan), the cover and stand-in lists in Assign cover's groups
 *   (groupCoverOptions, groupStandInOptions), and the list of who could go in (groupCouldGoIn, R41);
 * - one record's: activeOn, blockAppliesOn, isAvailability, blocksMeet, repeatOf, REPEATS, datesOf,
 *   everyFewWeeks, repeatLanding, weekOfCycle, cycleWeeks (R45), specialDaysOn, specialDayDates, programDayOccurs, programDayDates,
 *   openWeekdays, isOpenOn, whyClosed, isUsableRatio, compareNames, coverPlaceId.
 * Each is the question of the same name in the rules (core/engine/rules/src/lib.rs), pinned by the
 * rules' cases (core/engine/rules/cases). Two are answered on this side, from what the rules are given:
 * compareNames is the names order the rules ask the page for (R35, kvellEngine), and REPEATS the
 * repeats a usual block may have (R36), held to the rules by the doorway's tests.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 */
// @ts-check
/** @import { CouldGoIn, CouldGoInGroup, Records, Frozen, DayPlan, CoverAnswer, StandInAnswer, UsualDay, DayHours, UsualRoomBlock, RequestCheck, DayStatus, Grouped, CoverOption, StandInOption, Engine, HeldToken, Problem, Teacher, UsualBlock, SpecialDay, ProgramDay, Center, Cover, DateText, TimeText, Id } from 'kvell/types' */
import RULES from '@salesforce/resourceUrl/kvellRules';
import { startEngine, startEngineNow, compareNames } from 'c/kvellEngine';

export { compareNames };

/** R36: the repeats a usual block may have (a retired one is read as everyFewWeeks says). */
export const REPEATS = Object.freeze(['weekly', 'dates']);

// ---------- starting the rules ----------

/** ACT-1: what a page says of rules it couldn't load, whatever stopped them (Try again fetches them again). */
const COULD_NOT_LOAD = "Kvell couldn't load its rules. Check the connection and try again.";
const LOAD_WITHIN = 30_000; // ms: a download that hangs is given up, so the page offers Try again

/** @type {WebAssembly.Module | null} the WebAssembly module, kept to start the rules again */
let compiled = null;
/** @type {Engine | null} */
let engine = null;
/** @type {Promise<void> | null} */
let ready = null;

/**
 * Settles once the rules can be asked; call it before the first screen draws.
 * @returns {Promise<void>}
 */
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

/** @returns {Promise<Engine>} */
async function fetchAndStart() {
    const answer = await fetch(/** @type {string} */ (RULES));
    if (!answer.ok) throw new Error(`The rules were refused (${answer.status}).`);
    compiled = await WebAssembly.compile(await answer.arrayBuffer());
    return startEngine(compiled);
}

/**
 * `work`'s answer, or a refusal once `ms` have passed without one.
 * @template T
 * @param {number} ms
 * @param {Promise<T>} work
 * @returns {Promise<T>}
 */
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

/** @type {Promise<void> | null} the waiting start after a failure, while it runs: never two at once */
let restarting = null;
/** @type {Set<() => void>} the screens drawn again once the rules are back after a failure */
const listeners = new Set();
let telling = false; // while they are told: a failure then is never told again, so it can't loop
let toTell = false; // a telling waiting for the drawing under way to end

/**
 * ACT-2: `draw` is called once the rules are back after a failure, so a screen that said the rules
 * had stopped is drawn again: a moment after they started again at once (when the drawing that met
 * the failure has ended), or once a waiting start (below) has them back. Not for a start a screen's
 * own drawing after such a call needed: records that make the rules fail every time are said once,
 * not in a loop. Each screen's drawing is its own: one that fails stops no other. Answers a function
 * that stops it (for a screen gone).
 * @param {() => void} draw
 * @returns {() => boolean}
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
        engine = startEngineNow(/** @type {WebAssembly.Module} */ (compiled));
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
        restarting = startEngine(/** @type {WebAssembly.Module} */ (compiled))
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

/**
 * A call into the rules: if the WebAssembly failed during it, it throws and the rules start again.
 * @template T
 * @param {() => T} work
 * @returns {T}
 */
function guarded(work) {
    try {
        return work();
    } catch (e) {
        if (/** @type {{ stopped?: boolean } | null} */ (e)?.stopped) restart();
        throw e;
    }
}

/**
 * Asks the rules one question.
 * @param {string} question
 * @param {...unknown} args
 * @returns {any} any: each question answers its own shape; each exported call below says which.
 */
function ask(question, ...args) {
    const asked = engine;
    if (!asked) throw notReady();
    return guarded(() => asked.ask(question, ...args));
}

// ---------- the records, copied across once per data set ----------

const HOLD = 4; // data sets held at once: a screen's records, its records as of today, and one or two before
/** @type {{ data: object, token: HeldToken }[]} the latest last */
const held = [];

/**
 * The token standing for `data` in the rules, holding it if it isn't yet; anything not a record goes as it is.
 * @param {unknown} data
 * @returns {unknown}
 */
function records(data) {
    if (data === null || typeof data !== 'object') return data;
    const at = held.findIndex((h) => h.data === data);
    if (at >= 0) {
        const [h] = held.splice(at, 1);
        held.push(h);
        return h.token;
    }
    const holder = engine;
    if (!holder) throw notReady();
    const token = guarded(() => holder.hold(/** @type {Records} */ (data)));
    held.push({ data, token });
    while (held.length > HOLD) {
        const { token: old } = /** @type {{ token: HeldToken }} */ (held.shift());
        guarded(() => holder.release(old));
    }
    return token;
}

/**
 * Asks about a data set: its records held, then the question.
 * @param {string} question
 * @param {Records | null | undefined} data
 * @param {...unknown} rest
 * @returns {any} any: as `ask`, each exported call below says what it answers.
 */
function askAbout(question, data, ...rest) {
    return ask(question, records(data), ...rest);
}

/** @type {WeakMap<object, Map<string, unknown>>} answers kept per data set (they go when the data set does), by question and arguments */
const keptByData = new WeakMap();

/**
 * @template T
 * @param {Records | null | undefined} data
 * @param {string} question
 * @param {unknown[]} rest
 * @param {() => T} work
 * @returns {T}
 */
function kept(data, question, rest, work) {
    if (data === null || typeof data !== 'object') return work();
    let answers = keptByData.get(data);
    if (!answers) keptByData.set(data, (answers = new Map()));
    const key = JSON.stringify([question, ...rest]);
    if (!answers.has(key)) answers.set(key, work()); // a throw is never kept: it throws again
    return /** @type {T} */ (answers.get(key));
}

/**
 * Whether an answer is kept for this data set, question and arguments.
 * @param {Records | null | undefined} data
 * @param {string} question
 * @param {unknown[]} rest
 */
function isKept(data, question, rest) {
    return data !== null && typeof data === 'object' && Boolean(keptByData.get(data)?.has(JSON.stringify([question, ...rest])));
}

// ---------- the large calls ----------

/**
 * An answer every screen shares, frozen all through, so no screen can change it for the others.
 * @template T
 * @param {T} x
 * @returns {Frozen<T>}
 */
function frozen(x) {
    if (x && typeof x === 'object' && !Object.isFrozen(x)) {
        for (const v of Object.values(x)) frozen(v);
        Object.freeze(x);
    }
    return /** @type {Frozen<T>} */ (x);
}

/**
 * R1 to R39: a day planned. Kept per data set and date, shared and frozen all through.
 * @param {Records} data
 * @param {DateText} date
 * @returns {Frozen<DayPlan>}
 */
export function planDay(data, date) {
    return kept(data, 'planDay', [date], () => frozen(/** @type {DayPlan} */ (askAbout('planDay', data, date))));
}

/**
 * The usual room blocks that apply on a date. Kept per data set and date, shared and frozen all through.
 * @param {Records} data
 * @param {DateText} date
 * @returns {Frozen<UsualRoomBlock[]>}
 */
export function usualRoomBlocks(data, date) {
    return kept(data, 'usualRoomBlocks', [date], () => frozen(/** @type {UsualRoomBlock[]} */ (askAbout('usualRoomBlocks', data, date))));
}

/**
 * A date's usual hours and who is scheduled, or null when it is closed. Kept, shared and frozen all through.
 * @param {Records} data
 * @param {DateText} date
 * @returns {Frozen<UsualDay> | null}
 */
export function usualDay(data, date) {
    return kept(data, 'usualDay', [date], () => frozen(/** @type {UsualDay | null} */ (askAbout('usualDay', data, date))));
}

/**
 * R46 (D203): a teacher's usual hours on a date, as a shift switch names them (the start of their first usual
 * block to the end of their last), or null on a closed day or when they have none.
 * @param {Records} data
 * @param {Id} teacherId
 * @param {DateText} date
 * @returns {{ start: TimeText, end: TimeText } | null}
 */
export function usualHours(data, teacherId, date) {
    return kept(data, 'usualHours', [teacherId, date], () => frozen(/** @type {{ start: TimeText, end: TimeText } | null} */ (askAbout('usualHours', data, teacherId, date))));
}

/**
 * R46 (D203): `usualHours` for each teacher named, in order, from one question (T8): the rules prepare the
 * day once for all of them. Each answer is kept as `usualHours` keeps its own, so asking one after is free.
 * @param {Records} data
 * @param {readonly Id[]} teacherIds
 * @param {DateText} date
 * @returns {({ start: TimeText, end: TimeText } | null)[]}
 */
export function usualHoursOf(data, teacherIds, date) {
    // Ids that aren't a list, or none, are the rules' to answer (refused, or the records checked).
    // any: the rules' answer to a misshapen call is a refusal or an empty list, typed below as the list.
    if (!Array.isArray(teacherIds) || !teacherIds.length) return /** @type {any} */ (askAbout('usualHoursOf', data, teacherIds, date));
    const missing = teacherIds.filter((id) => !isKept(data, 'usualHours', [id, date]));
    if (missing.length) {
        const answers = /** @type {({ start: TimeText, end: TimeText } | null)[]} */ (askAbout('usualHoursOf', data, [...missing], date));
        missing.forEach((id, i) => kept(data, 'usualHours', [id, date], () => frozen(answers[i])));
    }
    return teacherIds.map((id) => usualHours(data, id, date));
}

/**
 * R60 (D199): each person's hours on a date, in minutes (worked, break, time out by absence, usual, beyond
 * their usual day or as needed, and whether a cover took their break), for hours for payroll.
 * @param {Records} data
 * @param {DateText} date
 * @returns {Frozen<DayHours[]>}
 */
export function dayHours(data, date) {
    return kept(data, 'dayHours', [date], () => frozen(/** @type {DayHours[]} */ (askAbout('dayHours', data, date))));
}

/**
 * R47 (D195, D197, D204): what a time-off request runs into, each { check, refuses, ... }: `closed` (every day
 * it asks for), `noNewTimeOff` with `dates`, `notice` with `hours`, and `roomOut` with `roomIds` (when the
 * center notes it). `sent` is when it came, { date, time } on the center's clock, or null when unknown.
 * @param {Records} data
 * @param {{ teacherId?: Id | null, startDate?: DateText | null, endDate?: DateText | null, start?: TimeText | null, end?: TimeText | null, sick?: boolean }} request
 * @param {{ date: DateText, time: TimeText } | null} sent
 * @returns {Frozen<RequestCheck[]>}
 */
export function requestChecks(data, request, sent) {
    const r = request ?? {};
    const asked = { teacherId: r.teacherId ?? null, startDate: r.startDate ?? null, endDate: r.endDate ?? null, start: r.start ?? null, end: r.end ?? null, sick: r.sick === true };
    return kept(data, 'requestChecks', [asked, sent ?? null], () =>
        frozen(/** @type {RequestCheck[]} */ (askAbout('requestChecks', data, asked, sent ?? null))));
}

/**
 * The next day after `date` the center opens, or null when none comes. Kept per data set and date.
 * @param {Records} data
 * @param {DateText} date
 * @returns {DateText | null}
 */
export function nextOpenDay(data, date) {
    return kept(data, 'nextOpenDay', [date], () => askAbout('nextOpenDay', data, date));
}

/**
 * Where a special program runs, in words, and its room when it has one.
 * @param {Records} data
 * @param {unknown} program
 * @returns {{ text: string, roomId: Id | null }}
 */
export function programWhere(data, program) {
    return askAbout('programWhere', data, program);
}

/**
 * The teachers and rooms a problem is about, whatever fields it uses.
 * @param {Problem | Frozen<Problem>} problem
 * @param {Records} data
 * @returns {{ teacherIds: Id[], roomIds: Id[] }}
 */
export function problemSubjects(problem, data) {
    return ask('problemSubjects', problem, records(data));
}

/**
 * R14, R11: cover for a stretch in one call: { refused, options }, where refused is the rules' refusal
 * (coverRefusal; null when they answer) and options who could cover (coverOptions; none when refused).
 * A refused stretch is said here, never thrown. One question works the day out once: coverOptions
 * refuses with a CoverRefused whose kind is coverRefusal's answer (kvellRules.test.js holds the two
 * alike). Kept per data set, date and stretch, shared and frozen all through.
 * @param {Records} data
 * @param {DateText} date
 * @param {Id} placeId
 * @param {string} start
 * @param {string} end
 * @returns {Frozen<CoverAnswer>}
 */
export function coverFor(data, date, placeId, start, end) {
    return kept(data, 'coverFor', [date, placeId, start, end], () => {
        try {
            const options = /** @type {CoverOption[]} */ (askAbout('coverOptions', data, date, placeId, start, end));
            return frozen(/** @type {CoverAnswer} */ ({ refused: null, options: options.filter(notErased(data)) }));
        } catch (e) {
            const refusal = /** @type {{ name?: string, kind?: string } | null} */ (e);
            if (refusal?.name === 'CoverRefused') return frozen(/** @type {CoverAnswer} */ ({ refused: refusal.kind ?? null, options: [] }));
            throw e;
        }
    });
}

/**
 * R41 (D187): who could go in to a place for a gap: every active teacher of any role in name order, each
 * with `can`, `whole`, the times they could give (`gives`), their group by role and the one plain fact
 * the pop-up says of them. A stretch the rules refuse throws a CoverRefused, as coverOptions does (the
 * pop-up asks it only for a stretch coverFor answered). Kept per data set, date and stretch, shared and
 * frozen all through.
 * @param {Records} data
 * @param {DateText} date
 * @param {Id} placeId
 * @param {string} start
 * @param {string} end
 * @returns {Frozen<CouldGoIn[]>}
 */
export function couldGoIn(data, date, placeId, start, end) {
    return kept(data, 'couldGoIn', [date, placeId, start, end], () => frozen(/** @type {CouldGoIn[]} */ (askAbout('couldGoIn', data, date, placeId, start, end)).filter(notErased(data))));
}

/**
 * R38 (D163), R40 (D175): everything about putting someone in an absent teacher's place on a date, in
 * one call: { allDay (absentAllDay), covers (standInCovers), pieces, options, shifts and byShift
 * (standInOptions, asked once for all four), blockIds (standInBlockIds) }. Asked again for the same data set, date and teacher it is the
 * same answer, shared and frozen all through: nobody changes it. The pieces, block ids and options are
 * worked out (and frozen) the first time they are read, so a screen that only asks who is in their place
 * (Today, for every absent teacher) plans nothing more.
 * @param {Records} data
 * @param {DateText} date
 * @param {Id} teacherId
 * @returns {Frozen<StandInAnswer>}
 */
export function standInFor(data, date, teacherId) {
    return kept(data, 'standInFor', [date, teacherId], () => {
        /**
         * @param {() => unknown} work
         * @returns {PropertyDescriptor}
         */
        const later = (work) => {
            /** @type {unknown} */
            let value;
            let done = false;
            // Kept only once worked out: a day the rules can't plan throws again on every read.
            return {
                enumerable: true,
                get: () => {
                    if (!done) {
                        value = frozen(work());
                        done = true;
                    }
                    return value;
                }
            };
        };
        const answer = { allDay: askAbout('absentAllDay', data, date, teacherId), covers: frozen(askAbout('standInCovers', data, date, teacherId)) };
        // standInOptions answers the pieces with the options: one question, whichever is read first.
        /** @type {{ pieces: unknown, options: unknown, shifts: unknown, byShift: unknown } | null} */
        let both = null;
        // TEACH-670: nobody is put in for, or as, a person whose details were erased.
        const withPieces = () => (both ??= withoutErased(data, teacherId, askAbout('standInOptions', data, date, teacherId)));
        Object.defineProperties(answer, {
            pieces: later(() => withPieces().pieces),
            blockIds: later(() => askAbout('standInBlockIds', data, date, teacherId)),
            options: later(() => withPieces().options),
            // R40: a day of one shift has none (the rules leave both out).
            shifts: later(() => withPieces().shifts ?? []),
            byShift: later(() => withPieces().byShift ?? false)
        });
        // Frozen as it is (freezing through would read, and so work out, its last three now).
        return /** @type {Frozen<StandInAnswer>} */ (Object.freeze(answer));
    });
}

/**
 * R5: the records with each teacher inactive from their `inactiveFrom` on, as of `today`. The rules
 * say who that is; here the answer is made of the records' own objects, so it is the same object when
 * nobody's day has come (nothing is planned again needlessly), and each teacher not changed is the
 * same record. Shared like the other answers, and so read-only by its type; it is the records' own
 * objects, which the doorway doesn't freeze, since they are the screens' records.
 */
/** @type {WeakMap<object, { today: DateText, out: Readonly<Records> }>} */
const asOfKept = new WeakMap();
/**
 * @overload
 * @param {Records} data
 * @param {DateText} today
 * @returns {Readonly<Records>}
 */
/**
 * @overload
 * @param {null | undefined} data
 * @param {DateText} today
 * @returns {null | undefined}
 */
/**
 * @param {Records | null | undefined} data
 * @param {DateText} today
 * @returns {Readonly<Records> | null | undefined}
 */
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
        const down = /** @type {{ notReady?: boolean, stopped?: boolean } | null} */ (e);
        if (down?.notReady || down?.stopped) return before ? before.out : data;
        throw e;
    }
    const mine = Array.isArray(data.teachers) ? data.teachers : null;
    /** @type {Teacher[] | null} */
    const theirs = Array.isArray(answer?.teachers) ? answer.teachers : null;
    /** @type {Readonly<Records>} */
    let out = answer;
    if (mine && theirs && mine.length === theirs.length) {
        /** @type {(t: Teacher, i: number) => boolean} */
        const changed = (t, i) => theirs[i]?.active === false && t?.active !== false;
        out = mine.some(changed) ? { ...data, teachers: mine.map((t, i) => (changed(t, i) ? { ...t, active: false } : t)) } : data;
    } else if (!mine && !theirs) {
        out = data;
    }
    asOfKept.set(data, { today, out });
    return out;
}

// ---------- the small calls ----------

/** @type {WeakMap<object, DayStatus>} */
const statusKept = new WeakMap();
/**
 * R34, R30: a day's status from its plan: 'open', 'closed' or 'programsOnly'. Kept per plan.
 * @param {Frozen<DayPlan> | DayPlan} plan
 * @returns {DayStatus}
 */
export function dayStatus(plan) {
    if (plan === null || typeof plan !== 'object') return ask('dayStatus', plan);
    if (!statusKept.has(plan)) statusKept.set(plan, ask('dayStatus', plan));
    return /** @type {DayStatus} */ (statusKept.get(plan));
}

// R14: with no order the rules use the usual one (cover.rs, order_or), as Assign cover and a teacher's week ask.
/** @type {(options: readonly (CoverOption | Frozen<CoverOption>)[], order?: readonly Id[]) => Grouped<CoverOption>[]} */
export const groupCoverOptions = (options, order) => ask('groupCoverOptions', options, order);
/** R41: only those who could go in, by group (subs, teachers, admins), whole gap first, then by name. */
/** @type {(options: readonly (CouldGoIn | Frozen<CouldGoIn>)[]) => CouldGoInGroup[]} */
export const groupCouldGoIn = (options) => ask('groupCouldGoIn', options);
/** @type {(options: readonly (StandInOption | Frozen<StandInOption>)[]) => Grouped<StandInOption>[]} */
export const groupStandInOptions = (options) => ask('groupStandInOptions', options);
// R5: a missing date leaves only Active to go by (the rules check inactiveFrom only against a date);
// a missing teacher is not active.
/** @type {(teacher: Teacher | null | undefined, date: DateText | null | undefined) => boolean} */
export const activeOn = (teacher, date) => ask('activeOn', teacher, date);

/**
 * TEACH-670 (HIST-29): whether a person can be chosen for something on `date`: active then (activeOn) and not erased.
 * Every list of people to choose from (Record absence, a request's teacher, a meeting's people, a message's
 * recipients, who could cover or stand in) asks this, never activeOn alone: an erased person is still active on the
 * days before they left, and the door refuses anything for them. Counting who was there (ratios, past weeks) still
 * asks activeOn, so they keep counting (TEACH-671).
 * @param {Teacher | null | undefined} teacher
 * @param {DateText | null | undefined} date
 * @returns {boolean}
 */
export const choosable = (teacher, date) => Boolean(teacher) && !teacher?.erased && activeOn(teacher, date);

/**
 * TEACH-670: a filter that keeps the options (anything with a `teacherId`) of people not erased in `data`.
 * @param {Records} data
 * @returns {(option: { teacherId?: Id | null }) => boolean}
 */
function notErased(data) {
    const erased = new Set((data?.teachers ?? []).filter((t) => t?.erased).map((t) => t.id));
    return (option) => !erased.has(/** @type {Id} */ (option?.teacherId));
}

/**
 * TEACH-670: the rules' stand-in answer with nobody erased offered, and nobody offered at all in the place of
 * someone erased (their day can't be changed, HIST-29).
 * @param {Records} data
 * @param {Id} teacherId the absent person
 * @param {any} answer any: standInOptions' answer, of the shape the rules give it
 * @returns {any} any: the same answer, with the same shape
 */
function withoutErased(data, teacherId, answer) {
    if (!answer || typeof answer !== 'object') return answer;
    const absentErased = (data?.teachers ?? []).some((t) => t?.id === teacherId && t?.erased);
    const keep = absentErased ? () => false : notErased(data);
    /** @type {(list: unknown) => unknown} */
    const only = (list) => (Array.isArray(list) ? list.filter(keep) : list);
    // any: a shift is whatever shape the rules answered; only its `options` list is touched.
    const shifts = Array.isArray(answer.shifts) ? answer.shifts.map((/** @type {any} */ s) => (s && typeof s === 'object' ? { ...s, options: only(s.options) } : s)) : answer.shifts;
    return { ...answer, options: only(answer.options), shifts };
}
// R45 (D197): with the center, a block in certain weeks applies only in those weeks of its cycle.
/** @type {(block: UsualBlock, date: DateText, center?: Center | null) => boolean} */
export const blockAppliesOn = (block, date, center) => ask('blockAppliesOn', block, date, center);
/** R45: a date's week in the center's cycle (1 to its cycleWeeks), or null when schedules repeat every week. */
/** @type {(center: Center | null | undefined, date: DateText) => number | null} */
export const weekOfCycle = (center, date) => ask('weekOfCycle', center, date);
/** R45: how many weeks the center's usual schedules repeat over, 1 to 8 (1, every week, for anything else). */
/** @type {(center: Center | null | undefined) => number} */
export const cycleWeeks = (center) => ask('cycleWeeks', center);
/** @type {(block: UsualBlock) => boolean} */
export const isAvailability = (block) => ask('isAvailability', block);
/** @type {(a: UsualBlock, b: UsualBlock, center?: Center | null) => boolean} */
export const blocksMeet = (a, b, center) => ask('blocksMeet', a, b, center);
// R36: these four read only a block's repeat and chosen dates (records.rs), the dates a list or one
// text, so a block form's fields are read as a record's.
/** @type {(block: { repeats?: string | null }) => string} */
export const repeatOf = (block) => ask('repeatOf', block);
/** @type {(block: { dates?: readonly DateText[] | string | null }) => DateText[]} */
export const datesOf = (block) => ask('datesOf', block);
/** @type {(block: { repeats?: string | null }) => number | null} */
export const everyFewWeeks = (block) => ask('everyFewWeeks', block);
/** @type {(block: { repeats?: string | null, dates?: readonly DateText[] | string | null }) => string} */
export const repeatLanding = (block) => ask('repeatLanding', block);
/** @type {(specialDays: readonly SpecialDay[] | undefined, date: DateText) => SpecialDay[]} */
export const specialDaysOn = (specialDays, date) => ask('specialDaysOn', specialDays, date);
/** @type {(specialDay: SpecialDay, from: DateText, to: DateText) => DateText[]} */
export const specialDayDates = (specialDay, from, to) => ask('specialDayDates', specialDay, from, to);
/** @type {(programDay: ProgramDay, date: DateText) => boolean} */
export const programDayOccurs = (programDay, date) => ask('programDayOccurs', programDay, date);
// R27, repeating as R23: this reads only a day's date, last date and days taken off (records.rs,
// special_day_dates). placementProblems passes just those three, built from a placing's draft, with no id or programId.
/** @type {(programDay: Pick<ProgramDay, 'date' | 'repeatUntil' | 'skippedDates'>, from: DateText, to: DateText) => DateText[]} */
export const programDayDates = (programDay, from, to) => ask('programDayDates', programDay, from, to);
/** @type {(center: Center | undefined) => number[]} */
export const openWeekdays = (center) => ask('openWeekdays', center);
/** @type {(center: Center | undefined, date: DateText) => boolean} */
export const isOpenOn = (center, date) => ask('isOpenOn', center, date);
// The rules give the names of the special days that close the whole center (records.rs, why_closed), not the days.
/** @type {(center: Center | undefined, date: DateText) => { specialDays: string[], weekday: number | null } | null} */
export const whyClosed = (center, date) => ask('whyClosed', center, date);
/** @type {(childrenPerTeacher: unknown) => boolean} */
export const isUsableRatio = (childrenPerTeacher) => ask('isUsableRatio', childrenPerTeacher);
/** @type {(cover: Partial<Cover>) => Id | null} */
export const coverPlaceId = (cover) => ask('coverPlaceId', cover);
