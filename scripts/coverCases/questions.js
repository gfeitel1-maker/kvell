/**
 * The rules' questions the cases ask (core/engine/rules/cases/README.md), by their names in the rules:
 * what the rules in Rust must answer, case by case (the Rust plan, step 2). The doorway (kvellRules)
 * offers the screens fewer, larger calls made of these (coverFor, standInFor); the cases keep asking the
 * smaller ones, so each answer stays pinned on its own. The recorder (record.mjs) wraps these; the
 * case runner (scripts/coverCases.test.js) asks only these.
 */
module.exports = Object.freeze([
    'planDay',
    'dayStatus',
    'problemSubjects',
    'nextOpenDay',
    'usualDay',
    'usualRoomBlocks',
    'coverOptions',
    'coverRefusal',
    'groupCoverOptions',
    'coverGroupOf',
    'coverPlaceId',
    'programWhere',
    'standInOptions',
    'standInPieces',
    'standInCovers',
    'standInBlockIds',
    'groupStandInOptions',
    'absentAllDay',
    'activeOn',
    'teachersAsOf',
    'blockAppliesOn',
    'isAvailability',
    'blocksMeet',
    'repeatOf',
    'datesOf',
    'everyFewWeeks',
    'repeatLanding',
    'specialDaysOn',
    'specialDayDates',
    'programDayOccurs',
    'programDayDates',
    'openWeekdays',
    'isOpenOn',
    'whyClosed',
    'isUsableRatio',
    'compareNames',
    'couldGoIn',
    'groupCouldGoIn',
    'weekOfCycle',
    'cycleWeeks',
    'usualHours',
    'requestChecks',
    'dayHours',
    'usualHoursOf'
]);
