/**
 * The rules' one doorway (docs/rules.md, the COVER part of the protocol). Every screen and the
 * connector ask Kvell's rules through here, never coverageRules itself, so the rules can be built
 * another way (Rust, as WebAssembly or turned into plain JavaScript) by changing this module alone.
 * The plain date and time helpers (toMinutes, addDays, …) are kvellDateTime's, not the rules'.
 *
 * Loading: `rulesReady()` answers a promise that settles once the rules can be asked. The frame
 * waits for it with the first read of the records, so it has settled before the first screen draws;
 * after that every rule below answers at once, as a plain function call, as it always has. Today the
 * rules are this repository's JavaScript, loaded with this module, so it has settled already. A build
 * that has to fetch and start the rules (WebAssembly does, and can't start synchronously) starts
 * them here, once, and settles the promise when they are in; until then a rule asked is a mistake
 * in the caller, never an answer.
 *
 * What it answers, in the rules' words (docs/rules.md, "Rules input"):
 * - a day: planDay(data, date) and what it found: dayStatus, problemSubjects, nextOpenDay, usualDay,
 *   usualRoomBlocks;
 * - a cover: coverOptions, coverRefusal, groupCoverOptions, coverGroupOf, coverPlaceId, programWhere;
 * - a whole-day stand-in (R38): standInOptions, standInPieces, standInCovers, standInBlockIds,
 *   groupStandInOptions, absentAllDay;
 * - one record's rule: activeOn, teachersAsOf, blockAppliesOn, isAvailability, blocksMeet, repeatOf,
 *   REPEATS, datesOf, everyFewWeeks, repeatLanding, specialDaysOn, specialDayDates, programDayOccurs,
 *   programDayDates, openWeekdays, isOpenOn, whyClosed, isUsableRatio, compareNames.
 * Each is documented where it is written, in coverageRules.js.
 */
export {
    planDay,
    dayStatus,
    problemSubjects,
    nextOpenDay,
    usualDay,
    usualRoomBlocks,
    coverOptions,
    coverRefusal,
    groupCoverOptions,
    coverGroupOf,
    coverPlaceId,
    programWhere,
    standInOptions,
    standInPieces,
    standInCovers,
    standInBlockIds,
    groupStandInOptions,
    absentAllDay,
    activeOn,
    teachersAsOf,
    blockAppliesOn,
    isAvailability,
    blocksMeet,
    repeatOf,
    REPEATS,
    datesOf,
    everyFewWeeks,
    repeatLanding,
    specialDaysOn,
    specialDayDates,
    programDayOccurs,
    programDayDates,
    openWeekdays,
    isOpenOn,
    whyClosed,
    isUsableRatio,
    compareNames
} from 'c/coverageRules';

const READY = Promise.resolve();

/** Settles once the rules can be asked; call it before the first screen draws. */
export function rulesReady() {
    return READY;
}
