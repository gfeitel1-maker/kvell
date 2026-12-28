/**
 * The rules, for tests. The screens' calls come from the rules' doorway (core/screens/lwc/kvellRules),
 * which asks the rules in Rust, built as WebAssembly, and keeps what the screens share, as the rules in
 * JavaScript kept it before step 2c of the Rust plan removed them. The smaller questions a screen's call
 * is made of (scripts/coverCases/questions.js) are asked of the rules directly. A few helpers below ask
 * the rules what the rules in JavaScript once offered on their own; the plain date and time helpers are
 * kvellDateTime's. Jest is given the rules already compiled (jest.config.js), so they answer at once.
 */
import fs from 'fs';
import path from 'path';
import RULES from '@salesforce/resourceUrl/kvellRules';
import { startEngineNow } from 'c/kvellEngine';
import { planDay, specialDaysOn } from 'c/kvellRules';

export {
    planDay,
    coverFor,
    couldGoIn,
    groupCouldGoIn,
    standInFor,
    nextOpenDay,
    usualDay,
    usualHours,
    usualHoursOf,
    dayHours,
    requestChecks,
    usualRoomBlocks,
    teachersAsOf,
    problemSubjects,
    programWhere,
    dayStatus,
    groupCoverOptions,
    groupStandInOptions,
    activeOn,
    hasLeft,
    startsOn,
    choosable,
    onTheList,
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
    coverPlaceId,
    weekOfCycle,
    cycleWeeks
} from 'c/kvellRules';
export { CoverRefused } from 'c/kvellEngine';
export { addDays, toMinutes, toTime, weekdayOf, checkTimes, splitDates, isDate, todayIn } from 'c/kvellDateTime';

let engine = startEngineNow(RULES);
const asked =
    (question) =>
    (...args) => {
        try {
            return engine.ask(question, ...args);
        } catch (e) {
            // A broken engine fails this test alone; the next one starts again.
            if (e?.stopped) engine = startEngineNow(RULES);
            throw e;
        }
    };

export const coverOptions = asked('coverOptions');
export const coverRefusal = asked('coverRefusal');
export const coverGroupOf = asked('coverGroupOf');
export const standInOptions = asked('standInOptions');
export const standInPieces = asked('standInPieces');
export const standInCovers = asked('standInCovers');
export const standInBlockIds = asked('standInBlockIds');
export const absentAllDay = asked('absentAllDay');
// When someone is taken (R62, R63): asked of the rules by no screen yet, and in no list of the cases' questions.
export const takenOn = asked('takenOn');
export const takenFrom = asked('takenFrom');
export const takenBetween = asked('takenBetween');

/** Every kind of problem the rules report: the table in docs/rules.md ("Problem kinds"), which scripts/rules.test.js holds to the rules' cases. */
// Only Jest loads this file, which gives every file its own __dirname.
// eslint-disable-next-line no-undef
const RULES_PAGE = fs.readFileSync(path.join(__dirname, '../../docs/rules.md'), 'utf8');
export const PROBLEM_KINDS = Object.freeze([...RULES_PAGE.split('## Problem kinds')[1].matchAll(/^\| ([a-z][a-zA-Z]+) \| R/gm)].map((m) => m[1]));

/** Why a room's or program's need can be unknown (R6, R28, R65), as the plan's needUnknown says it; scripts/rules.test.js holds it to the rules' cases. */
export const NEED_UNKNOWN_REASONS = Object.freeze(['badCount', 'badStaffCount', 'noAgeGroup', 'missingAgeGroup', 'invalidRatio', 'unclearNeed', 'badNeedLine']);

/** The groups cover options come in (R14, SHOW-100), in order, as groupCoverOptions gives them; one more, notHere, comes last when someone can't be here (R61). */
export const COVER_GROUPS = Object.freeze(['free', 'away', 'elsewhere', 'off', 'here', 'absent']);

/** R23: whether a special day falls on a date, as specialDaysOn finds it. */
export const specialDayOccurs = (day, date) => specialDaysOn([day], date).length > 0;

const OPEN_ALL_DAY = {
    openTime: '00:00',
    closeTime: '24:00',
    openWeekdays: [1, 2, 3, 4, 5, 6, 7],
    specialDays: []
};

// The two helpers below are the tests' own, built on planDay: the rules in Rust have no such
// question, so each plans a small made-up center and reads the answer from its plan.

/**
 * R6: the teachers a room needs for `children` at a minute of the day, from its age groups (a Map by
 * id): the need the plan gives that minute, in a center open all day; null when it can't be known.
 */
export function requiredTeachers(room, groups, children, minute) {
    const data = {
        center: OPEN_ALL_DAY,
        ageGroups: [...groups.values()],
        rooms: [{ ...room, active: true, childCount: children }],
        teachers: [],
        usualBlocks: [],
        absences: [],
        covers: []
    };
    const planned = planDay(data, '2026-12-07').rooms.find((r) => r.roomId === room.id);
    if (planned.needUnknown) return null;
    return planned.required.find((s) => toMinutesOf(s.start) <= minute && minute < toMinutesOf(s.end)).need;
}
const toMinutesOf = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** R36: why a usual block can never be used (the kind of problem the plan reports about it), or null. */
export function usualBlockRefusal(block) {
    const data = {
        center: OPEN_ALL_DAY,
        ageGroups: [],
        rooms: [
            {
                id: block.roomId ?? 'r',
                name: 'Room',
                active: true,
                childCount: 0,
                ageGroupIds: []
            }
        ],
        teachers: [{ id: block.teacherId ?? 't', name: 'Ana Example', active: true }],
        usualBlocks: [block],
        absences: [],
        covers: []
    };
    return planDay(data, '2026-12-07').problems.find((p) => p.recordId === block.id)?.kind ?? null;
}
