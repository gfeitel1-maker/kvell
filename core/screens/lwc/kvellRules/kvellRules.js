/**
 * The rules' one doorway (docs/rules.md, the COVER part of the protocol). Every screen and the
 * connector ask Kvell's rules through here, never coverageRules itself, so building the rules another
 * way (Rust, as WebAssembly or turned into plain JavaScript) changes what this module loads, not the
 * screens. Nothing else reaches the rules: the plain date and time helpers are kvellDateTime's own, and
 * the door in memory (core/door/memoryDoor.js) keeps its own test of whether a usual block applies on a
 * date, as Salesforce's door does.
 *
 * Loading: `rulesReady()` answers a promise that settles once the rules can be asked. The frame
 * waits for it with the first read of the records, and the preview before it shows a screen, so it
 * has settled before the first screen draws;
 * after that every rule below answers at once, as a plain function call, as it always has. Today the
 * rules are this repository's JavaScript, loaded with this module, so it has settled already. A build
 * that has to fetch and start the rules (WebAssembly does, and can't start synchronously) starts
 * them here, once, and settles the promise when they are in; until then a rule asked is a mistake
 * in the caller, never an answer.
 *
 * What a call copies: a call into rules built as WebAssembly copies what it is given across, and its
 * answer back. So the questions about a center's records (`data`, docs/data.md "Rules input") are few
 * and large, each answering a whole question a screen asks. A data set is never changed in place (a
 * change makes a new one), so a build that copies the records across keeps them per data set, as
 * today's rules keep what they work out from one: asking again about the same records then copies only
 * the new arguments. The rest are small: each is given one record, a
 * center's own settings, or an answer's few fields, never the records.
 *
 * The large calls, given the records:
 * - planDay(data, date): a day planned (R1 to R38);
 * - coverFor(data, date, placeId, start, end): cover for a stretch, { refused, options } (R14, R11);
 * - standInFor(data, date, teacherId): one person in an absent teacher's place, { allDay, covers,
 *   pieces, blockIds, options } (R38);
 * - and for screens looking about a day: nextOpenDay, usualDay, usualRoomBlocks, teachersAsOf,
 *   problemSubjects, programWhere.
 * The small calls:
 * - an answer's: dayStatus(plan), and the cover and stand-in lists in Assign cover's groups
 *   (groupCoverOptions, groupStandInOptions);
 * - one record's: activeOn, blockAppliesOn, isAvailability, blocksMeet, repeatOf, REPEATS, datesOf,
 *   everyFewWeeks, repeatLanding, specialDaysOn, specialDayDates, programDayOccurs, programDayDates,
 *   openWeekdays, isOpenOn, whyClosed, isUsableRatio, compareNames, coverPlaceId.
 * Each is documented where it is written, in coverageRules.js. The rules' cases
 * (core/engine/rules/cases) ask the rules by their own names, the smaller ones the large calls are
 * made of included: those are what the rules in Rust must answer.
 */
export {
    planDay,
    coverFor,
    standInFor,
    nextOpenDay,
    usualDay,
    usualRoomBlocks,
    teachersAsOf,
    problemSubjects,
    programWhere,
    dayStatus,
    groupCoverOptions,
    groupStandInOptions,
    activeOn,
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
    compareNames,
    coverPlaceId
} from 'c/coverageRules';

const READY = Promise.resolve();

/** Settles once the rules can be asked; call it before the first screen draws. */
export function rulesReady() {
    return READY;
}
