/**
 * Kvell's door in memory: the record keeper of Kvell on one computer (windows/) and on Cloudflare
 * (cloudflare/), reached through core/door/host.ts, and of the preview and the tests (the connector's
 * and the save sequence's). It answers as KvellController.loadCenter, KvellDoor and sendMessages do in
 * Salesforce; windows/ and cloudflare/ keep what it holds after every change. It holds
 * Salesforce-shaped records ({ centers, rooms, covers, ... } as loadCenter returns them), takes a
 * change as the door does ({ label, area, action, group, seen, words, steps } or { undo, words }),
 * runs its steps all or nothing, keeps the history, and answers in the door's own words and kinds:
 * { ok: true, entryId, ids, said?, touched? } or { ok: false, kind: 'refused' | 'changed', message }.
 *
 * What it checks, as KvellDoor does (core/door/cases/staticresources/KvellDoorCases.json holds the cases, which both doors answer):
 * - a change carries when its records were read (`seen`); a record saved after that is never
 *   written over (D93, HIST-3), nor a cover placed over a change since (HIST-4, HIST-16);
 * - a cover names one room or one special program, never both or neither (ACT-7, ACCESS-38);
 * - a cover is made only by a cover step, never as a plain record (HIST-19);
 * - nothing made or changed points at a record removed ("That was removed by someone else.", ACT-7, D170);
 * - a special program a cover staffs isn't removed (ACT-68), and one removed takes its days;
 * - a placed day that stops running on a date takes that date's covers (ACT-75);
 * - a special day removed takes its rooms; links become exactly those wanted (HIST-5);
 * - an age group removed takes its room links and is cleared from programs naming it (ROOMS-47);
 * - Undo by the admin who made the change only, once, never over a newer change (HIST-8);
 * - a change happens at one location: the one it names, or the only one. What it makes belongs there,
 *   and one touching or naming another location's record is refused (HIST-21, HIST-22), as is one
 *   naming a record that is nowhere, in the same words; one removed since is known where it was, as
 *   Salesforce's recycle bin keeps it, and left to its step's own words. With one center (or none)
 *   the records needn't say which they belong to: there is only the one.
 * - a location kept to the people chosen (Only_People_Chosen__c) is open to its owner, to overseers and
 *   to those; nobody else is answered anything of it, and only an overseer changes who (ACCESS-42 to
 *   ACCESS-47); only an empty location is removed (ACCESS-48), and its history goes with it;
 * - in a center moved over (its saved state holds `access`), who may do what is the access question's instead
 *   (mayAccess.ts), and accessPage and changeAccess show and change it (docs/engineering/access-door.md); moveLook, moveOver and
 *   moveCheck move one over, for core/door/moveDesk.ts alone, and nameSuperAdmin and triedToName are the way back in, for
 *   cloudflare/wayBack.ts alone (docs/engineering/access-move.md); changePerson says that two teachers are one person with a job in
 *   each department, or takes that back, and jobsOf reads it (docs/engineering/access-one-person.md);
 * - a teacher or a room is never removed by a removal, as Salesforce's permission set refuses it (ACCESS-3,
 *   D232); Undo of adding one still takes it away here, where Salesforce refuses (an open difference,
 *   docs/engineering/door-contract.md);
 * - Salesforce's validation rules for times on 5-minute marks, an end after its start, a ratio of at
 *   least 1 and a teacher's first day before the day they are inactive from, in their own words (SALESFORCE_REFUSES, DATA-62, D234).
 * Not modelled: field types and Salesforce's other validation rules and required fields, any other sharing
 * and field access, and the loader's date limits other than absences, covers, marked-fine rooms and day
 * changes in range. Support codes are the host's (core/door/host.ts, HIST-10).
 *
 * Time is a clock that moves one second with each change, so `seen` from a read is never before a
 * save made earlier. Every name in any example is invented. Plain JavaScript, importing only the access
 * question, its changes, a center's move to it (moveAccess.ts) and where a name is written in text (wholeName.ts): whether a usual block repeats onto a date (R36) is the keeper's own
 * (blockAppliesOn, below), as KvellDoor has its own in Apex, both held to the door's cases.
 */
import { change as accessAfter, isToSeeAbout, nameSuper, toSee } from './changeAccess.ts';
import { chainOf, isBlank, isDate, isId, isRecord, may, onlyEntry, records as entriesOf, userWhoCounts } from './mayAccess.ts';
import { move } from './moveAccess.ts';
import { datesIn, inZone, isDay, merged, momentOf, opened, putOn, readKept, saysTheSame, TAKEN_VERSION } from './takenTimes.ts';
import { escaped, halfText, nameWords, namesSomeone, pointAt, pointBefore, SPACE, wholeNameAt, wordy } from './wholeName.ts';

const LISTS = {
    Kvell_Center__c: 'centers', Kvell_Age_Group__c: 'ageGroups', Kvell_Room__c: 'rooms', Kvell_Room_Age_Group__c: 'roomAgeGroups',
    Kvell_Daily_Count__c: 'dailyCounts', Kvell_Teacher__c: 'teachers', Kvell_Usual_Block__c: 'usualBlocks', Kvell_Absence__c: 'absences',
    Kvell_Cover__c: 'covers', Kvell_Special_Day__c: 'specialDays', Kvell_Special_Day_Room__c: 'specialDayRooms', Kvell_Request__c: 'requests',
    Kvell_Message__c: 'messages', Kvell_Override__c: 'overrides', Kvell_Program__c: 'programs', Kvell_Program_Day__c: 'programDays',
    Kvell_Message_Template__c: 'messageTemplates', Kvell_Calendar_Event__c: 'calendarEvents', Kvell_Day_Change__c: 'dayChanges',
    Kvell_Meeting__c: 'meetings'
};
const DATED = ['absences', 'covers', 'overrides', 'dayChanges']; // read only in the dates asked for (covers: also a new year's month, DATA-43)
const FIRST_DAY_COVERS = 31; // DATA-43: a new school year's covers are read from its first day to this many days after
const plusDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
// The records that say their location themselves; every other hangs off a teacher, a room or a special day (docs/data.md).
const OWN = new Set(['ageGroups', 'rooms', 'teachers', 'specialDays', 'programs', 'programDays', 'messageTemplates', 'calendarEvents', 'requests']);
const CREATED = ['Kvell_Request__c', 'Kvell_Override__c']; // read with who made them and when
// Where a step names a record (HIST-21): its own id, the records a cover or links step names, and the
// lookups in its fields. A string there that no record has, nor ever had, is nowhere.
const NAMES_ONE = new Set([
    'id', 'teacherId', 'roomId', 'programId', 'standsInFor', 'parent',
    'Center__c', 'Teacher__c', 'Room__c', 'Program__c', 'Age_Group__c', 'Special_Day__c', 'Stands_In_For__c', 'Request__c', 'Replaces__c'
]);
const NAMES_MANY = new Set(['wanted', 'standInBlocks']);
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// R36 (D163): every week or on chosen dates; a block once saved to repeat every 2, 3 or 4 weeks is read as it
// was, a repeat the rules don't know, so it applies on no date until the admin changes it.
const REPEATS = { 'Every Week': 'weekly', 'On Chosen Dates': 'dates', 'Every 2 Weeks': 'every2', 'Every 3 Weeks': 'every3', 'Every 4 Weeks': 'every4' };

/** A usual block as Salesforce holds it, in the rules' words, for blockAppliesOn (as kvellRecords reads it). */
export function ruleBlock(b) {
    const day = WEEKDAY_NAMES.indexOf(b.Weekday__c);
    return {
        weekday: day < 0 ? b.Weekday__c : day === 0 ? 7 : day,
        effectiveFrom: b.Effective_From__c,
        effectiveUntil: b.Effective_Until__c,
        repeats: REPEATS[b.Repeats__c] ?? b.Repeats__c ?? 'weekly',
        dates: b.Dates__c ?? '',
        weeks: b.Weeks__c ?? ''
    };
}

/** A center as Salesforce holds it, in the rules' words, for blockAppliesOn's cycle (R45). */
export function ruleCenter(c) {
    return c ? { cycleWeeks: c.Cycle_Weeks__c, weekMarks: c.Week_Marks__c ?? '' } : null;
}

// ---------- R36: whether a usual block repeats onto a date (the keeper's own) ----------
// The same answers as the coverage rules' blockAppliesOn (scripts/memoryDoor.test.js holds them to it).
// The keeper is loaded by its path in plain Node (windows/server.ts, Cloudflare's worker), where the rules'
// doorway can't be, so it keeps this test itself, as Salesforce's keeper does (KvellDoor.repeatsOnto).

const wholeNumber = (value) => (typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : value);

/** ISO weekday (1 = Monday ... 7 = Sunday) of a real date written "YYYY-MM-DD", else null. */
function weekdayOfDate(date) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
    if (!match) return null;
    const when = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (when.getUTCMonth() !== Number(match[2]) - 1 || when.getUTCDate() !== Number(match[3])) return null;
    const day = when.getUTCDay();
    return day === 0 ? 7 : day;
}
const isDateText = (value) => weekdayOfDate(value) !== null;
const repeatOf = (block) => (block.repeats === undefined || block.repeats === null || block.repeats === '' ? 'weekly' : block.repeats);
const datesOf = (block) => (Array.isArray(block.dates) ? block.dates : typeof block.dates === 'string' ? block.dates.split(/[\s,;]+/).filter(Boolean) : []);

/** R1, R36: whether a usual block (in the rules' words, ruleBlock) can ever apply: a repeat Kvell knows, a weekday or chosen dates, real dates in order. */
function usable(block) {
    const repeat = repeatOf(block);
    if (repeat !== 'weekly' && repeat !== 'dates') return false;
    const weekday = wholeNumber(block.weekday);
    if (repeat !== 'dates' && !(Number.isInteger(weekday) && weekday >= 1 && weekday <= 7)) return false;
    if ([block.effectiveFrom, block.effectiveUntil].some((d) => d && !isDateText(d))) return false;
    if (repeat === 'dates') {
        const dates = datesOf(block);
        if (!dates.length || dates.some((d) => !isDateText(d))) return false;
    }
    return !(block.effectiveFrom && block.effectiveUntil && block.effectiveUntil < block.effectiveFrom);
}

// R45 (D197): the center's cycle of weeks, as the rules count it (records.rs, week_of_cycle).
const mondayOf = (date) => Date.parse(`${date}T00:00:00Z`) / 86400000 - (weekdayOfDate(date) - 1);
const textList = (value) => (Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\s,;]+/).filter(Boolean) : []);
/** R45: the center's cycleWeeks, a whole number from 1 to 8; anything else is 1. */
function cycleWeeks(center) {
    const n = wholeNumber(center?.cycleWeeks);
    return Number.isInteger(n) && n >= 1 && n <= 8 ? n : 1;
}
/** R45: a date's week in the cycle (1 to cycleWeeks), or null when schedules repeat every week. */
export function weekOfCycle(center, date) {
    const weeks = cycleWeeks(center);
    if (weeks <= 1 || !isDateText(date)) return null;
    const marks = textList(center.weekMarks)
        .map((m) => (typeof m === 'string' ? (([d, w]) => ({ date: d, week: w }))(m.split(':')) : m ?? {}))
        .map((m) => ({ date: m.date, week: wholeNumber(m.week) }))
        .filter((m) => isDateText(m.date) && Number.isInteger(m.week) && m.week >= 1 && m.week <= weeks)
        .map((m) => ({ monday: mondayOf(m.date), week: m.week }))
        .sort((a, b) => a.monday - b.monday || a.week - b.week);
    const monday = mondayOf(date);
    const mark = [...marks].reverse().find((m) => m.monday <= monday) ?? marks[0] ?? { monday: mondayOf('2024-01-01'), week: 1 };
    const n = Math.floor((monday - mark.monday) / 7);
    return ((((mark.week - 1 + n) % weeks) + weeks) % weeks) + 1;
}
const weeksOfBlock = (block) => textList(block.weeks).map(wholeNumber);
/** R45: a block's weeks can't be used: one that isn't a week of the cycle (only read when the cycle is longer than a week). */
function badWeeks(block, weeks) {
    return weeks > 1 && repeatOf(block) !== 'dates' && weeksOfBlock(block).some((w) => !(Number.isInteger(w) && w >= 1 && w <= weeks));
}

/**
 * R1, R36: whether a usual block (in the rules' words, ruleBlock) applies on a date: within its effective dates, every week on its weekday or on its chosen dates.
 * R45: with the center (ruleCenter), a block in certain weeks applies only in those weeks of its cycle.
 */
export function blockAppliesOn(block, date, center = null) {
    const weekday = weekdayOfDate(date);
    if (!block || weekday === null || !usable(block)) return false;
    if (badWeeks(block, cycleWeeks(center))) return false;
    if (block.effectiveFrom && date < block.effectiveFrom) return false;
    if (block.effectiveUntil && date > block.effectiveUntil) return false;
    if (repeatOf(block) === 'dates') return datesOf(block).includes(date);
    if (wholeNumber(block.weekday) !== weekday) return false;
    const week = weekOfCycle(center, date);
    const weeks = weeksOfBlock(block);
    return week === null || !weeks.length || weeks.includes(week);
}

class Answer extends Error {
    constructor(kind, message) {
        super(message);
        this.kind = kind;
    }
}
const refused = (message) => new Answer('refused', message);
/** ACCESS-3 (D232, D288): a removal on one computer or in the cloud never mentions Salesforce. */
export const notRemoved = (word) => `${capital(word('teachers', 'teachers'))} and ${word('rooms', 'rooms')} can't be removed. Make them inactive instead.`;
// ---------- a center's words (KIND-13) ----------
/** The singular each plural the door says is made from. */
const SINGULAR_OF = { teachers: 'teacher', rooms: 'room', locations: 'location', messages: 'message' };
const capital = (w) => w.charAt(0).toUpperCase() + w.slice(1);
/** A word in the plural by English spelling, as kvellWords' pluralOf. */
const pluralOf = (term) => (/(s|x|z|ch|sh)$/i.test(term) ? `${term}es` : /[^aeiou]y$/i.test(term) ? `${term.slice(0, -1)}ies` : `${term}s`);
/** Starts said like "you" or "won", which take "a" though spelled with a vowel (kvellWords' A_BEFORE). */
const A_BEFORE = /^(unani|uni|usu|use|usa|ute|uti|uran|ure|euro|eu|ewe|uk|once|one)/i;
/**
 * The words the door says its sentences with, as the screens have them (KIND-3): the center's own, else for a plural one made from its own
 * singular, else `fallback`; `aWord` puts "a" or "an" before it. `held()` is the words the screen sent with the change under way, which hold
 * a department's sheet's where it differs. A word is the center's own text: it is read and written out, never taken for a pattern.
 */
export function sayer(held) {
    const own = (key) => {
        const words = held();
        return typeof words?.[key] === 'string' && words[key].trim() ? words[key].trim() : '';
    };
    const word = (key, fallback) => own(key) || (Object.hasOwn(SINGULAR_OF, key) && own(SINGULAR_OF[key]) ? pluralOf(own(SINGULAR_OF[key])) : fallback);
    const aWord = (key, fallback) => {
        const w = word(key, fallback);
        return `${/^[aeiou]/i.test(w) && !A_BEFORE.test(w) ? 'an' : 'a'} ${w}`;
    };
    return { word, aWord };
}
/** "a room, program or age group", in the center's words. */
const aPlaceSaid = (word, aWord) => `${aWord('room', 'room')}, ${word('program', 'program')} or ${word('ageGroup', 'age group')}`;

/** HIST-8 (D288): Undo of an add would remove a teacher or a room, so every keeper refuses it in these words. */
const addedTeacherSaid = (aWord) => `Adding ${aWord('teacher', 'teacher')} can't be undone. Make them inactive instead.`;
const addedRoomSaid = (aWord) => `Adding ${aWord('room', 'room')} can't be undone. Make it inactive instead.`;
const addedBothSaid = (word) => `Adding ${word('teachers', 'teachers')} or ${word('rooms', 'rooms')} can't be undone. Make them inactive instead.`;
/** ACCESS-3 (D232): what a removal never takes, only makes inactive (a location goes only as ACCESS-48 says). */
const NEVER_REMOVED = new Set(['Kvell_Teacher__c', 'Kvell_Room__c']);
const FIVE = 'Times must be on 5-minute marks.';
const END_AFTER_START = 'End Time must be after Start Time.';
const SE = ['Start_Time__c', 'End_Time__c'];
/**
 * DATA-62 (D234): Salesforce's validation rules every keeper holds, object by object, each rule in the order of
 * its name (as Salesforce's objects name them; scripts/memoryDoor.test.js holds this to their files): `five`,
 * times that must be on 5-minute marks; `after`, a start and an end the end must be after (both given); `atLeastOne`,
 * numbers under 1 refused (given); `later`, two dates the second of which must be after the first (both given); each with the rule's own words. The Rust keeper holds the same (validation.rs).
 */
export const SALESFORCE_REFUSES = {
    Kvell_Absence__c: [{ rule: 'End_After_Start', after: SE, message: END_AFTER_START }, { rule: 'On_Five_Minutes', five: SE, message: FIVE }],
    Kvell_Age_Group__c: [{ rule: 'Ratio_At_Least_One', atLeastOne: ['Children_Per_Teacher__c', 'Nap_Children_Per_Teacher__c'], message: 'A ratio must be at least 1 child per teacher.' }],
    Kvell_Center__c: [
        { rule: 'Close_After_Open', after: ['Open_Time__c', 'Close_Time__c'], message: 'Close Time must be after Open Time.' },
        { rule: 'Open_On_Five_Minutes', five: ['Open_Time__c', 'Close_Time__c'], message: FIVE }
    ],
    Kvell_Cover__c: [{ rule: 'End_After_Start', after: SE, message: END_AFTER_START }, { rule: 'On_Five_Minutes', five: SE, message: FIVE }],
    Kvell_Day_Change__c: [
        { rule: 'End_After_Start', after: SE, also: ['Usual_Start_Time__c', 'Usual_End_Time__c'], message: END_AFTER_START },
        { rule: 'On_Five_Minutes', five: [...SE, 'Usual_Start_Time__c', 'Usual_End_Time__c'], message: FIVE }
    ],
    Kvell_Meeting__c: [{ rule: 'End_After_Start', after: SE, message: END_AFTER_START }, { rule: 'On_Five_Minutes', five: SE, message: FIVE }],
    Kvell_Override__c: [{ rule: 'End_After_Start', after: SE, message: END_AFTER_START }, { rule: 'On_Five_Minutes', five: SE, message: FIVE }],
    Kvell_Program__c: [{ rule: 'End_After_Start', after: SE, message: END_AFTER_START }, { rule: 'On_Five_Minutes', five: SE, message: FIVE }],
    Kvell_Program_Day__c: [{ rule: 'End_After_Start', after: SE, message: END_AFTER_START }, { rule: 'On_Five_Minutes', five: SE, message: FIVE }],
    Kvell_Room__c: [
        { rule: 'Close_After_Open', after: ['Open_Time__c', 'Close_Time__c'], message: 'Closing must be after opening.' },
        { rule: 'Hours_On_Five_Minutes', five: ['Open_Time__c', 'Close_Time__c'], message: FIVE },
        { rule: 'Nap_End_After_Start', after: ['Nap_Start__c', 'Nap_End__c'], message: 'Nap End must be after Nap Start.' },
        { rule: 'Nap_On_Five_Minutes', five: ['Nap_Start__c', 'Nap_End__c'], message: FIVE }
    ],
    Kvell_Special_Day__c: [
        { rule: 'Close_After_Open', after: ['Open_Time__c', 'Close_Time__c'], message: 'Closing must be after opening.' },
        { rule: 'On_Five_Minutes', five: ['Open_Time__c', 'Close_Time__c'], message: FIVE }
    ],
    // DATA-68: somebody inactive from their first day or before it would never have been there at all.
    Kvell_Teacher__c: [{ rule: 'First_Day_Before_Inactive', later: ['First_Day__c', 'Inactive_From__c'], message: 'The first day must be before the day they are inactive from.' }],
    Kvell_Usual_Block__c: [{ rule: 'End_After_Start', after: SE, message: END_AFTER_START }, { rule: 'On_Five_Minutes', five: SE, message: FIVE }]
};
/** KIND-9: the department sheets Kvell ships beside early childhood's, which is kept as blank: none yet. The Rust keeper and KvellSheets hold the same. */
export const SHEETS = new Set();
const UNKNOWN_SHEET = "Kvell doesn't know that department sheet. Nothing was saved.";
/** A number Salesforce would hold: a JSON number, or text of one (a blank, a yes or no, or other text is none). */
const numberIn = (v) => (typeof v === 'number' ? v : typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : null);
/** DATA-62: the words of the first rule of Salesforce's that `r`, a record of `o` as it would be saved, breaks; else null. */
export function salesforceRefuses(o, r) {
    const at = (field) => minutes(r[field]);
    for (const rule of SALESFORCE_REFUSES[o] ?? []) {
        const pairs = rule.after ? [rule.after, ...(rule.also ? [rule.also] : [])] : [];
        if (pairs.some(([start, end]) => at(start) !== null && at(end) !== null && at(end) <= at(start))) return rule.message;
        if ((rule.five ?? []).some((field) => at(field) !== null && at(field) % 5 !== 0)) return rule.message;
        if ((rule.atLeastOne ?? []).some((field) => numberIn(r[field]) !== null && numberIn(r[field]) < 1)) return rule.message;
        if (rule.later && rule.later.every((field) => isDate(r[field])) && r[rule.later[1]] <= r[rule.later[0]]) return rule.message;
    }
    return null;
}
/** DATA-63 to DATA-66 (D235, D280): a teacher's ID number is `Employee_Number__c`; the center's last one Kvell made is kept with the door's state (`idLast`), apart from the location records. */
const NUMBER = 'Employee_Number__c';
export const needsANumber = (word) => `Every ${word('teacher', 'teacher')} needs an ID number.`;
/** DATA-64: the last number is at most 15 digits (the Salesforce field's room); one more is never made. */
export const LAST_MAX = 999999999999999;
const NO_MORE = 'Kvell can\'t make another ID number. Type one instead. Nothing was saved.';
/** The last number as kept: a whole number from 0 to LAST_MAX, else 0 (anything else a place hands back is not one). */
const lastOf = (v) => (typeof v === 'number' || (typeof v === 'string' && /^\d{1,15}$/.test(v)) ? (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= LAST_MAX ? Number(v) : 0) : 0);
const OUTER = new RegExp(`^${SPACE}+|${SPACE}+$`, 'g');
/** An ID number as text, spaces at either end left out: a number given as a JSON number reads as its digits. */
const numberText = (v) => (v === null || v === undefined ? '' : String(v).replace(OUTER, ''));
/** DATA-65: ID numbers are the same when they are the same text ignoring letter case ("007" is not "7"). */
const sameNumber = (a, b) => numberText(a).toLowerCase() === numberText(b).toLowerCase();
// ---------- erasing a person's details (HIST-25 to HIST-31, D282, D291) ----------
/** What an erased person is called everywhere. */
export const FORMER = 'Former teacher';
const ERASED = 'Erased__c';
/** HIST-25: the line the history gains, with no name in it; its group marks the entry no Undo may touch. */
export const ERASE_LABEL = "Erased a person's details";
export const ERASE_GROUP = 'erase';
const NOTHING_ERASED = 'Nothing was erased.';
/** Taken out of the person's own record (the one the person is, DATA-67). */
const PERSON_FIELDS = ['Name', 'Email__c', 'Mobile__c', NUMBER, 'Preferred_Channel__c'];
/** HIST-26: what the person's own records hold of them, taken out whole, by field name (never by searching text). */
const OWNED_TEXT = {
    Kvell_Absence__c: ['Reason__c'],
    Kvell_Request__c: ['Text__c', 'From__c'],
    Kvell_Message__c: ['Subject__c', 'Body__c', 'Kvell_Text__c', 'Before__c', 'Result__c']
};
/**
 * HIST-30: the only fields, record by record, where a person's name, address or mobile is looked for in what anyone
 * typed or a message was made of: never an id, a date, a choice, a number or another teacher's own record.
 */
const NAMED_IN = {
    Kvell_Message__c: ['Subject__c', 'Body__c', 'Kvell_Text__c', 'Before__c', 'Result__c'],
    Kvell_Message_Template__c: ['Name', 'Subject__c', 'Body__c'],
    Kvell_Override__c: ['Note__c'],
    Kvell_Program__c: ['Name', 'Place__c'],
    Kvell_Special_Day__c: ['Name', 'From_Calendar__c'],
    Kvell_Room__c: ['Name', 'Needs__c'],
    Kvell_Age_Group__c: ['Name'],
    Kvell_Meeting__c: ['Label__c'],
    Kvell_Absence__c: ['Reason__c'],
    Kvell_Request__c: ['Text__c', 'From__c', 'Kind__c'],
    Kvell_Daily_Count__c: ['Source__c'],
    Kvell_Calendar_Event__c: ['Name'],
    Kvell_Center__c: ['Center_Contact__c']
};
/** HIST-32: what an address or a mobile taken out of text is written as. */
export const REMOVED = '(removed)';
/** A person's name as it is compared: spaces squeezed, letter case ignored. */
export const sameName = (a, b) => String(a ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === String(b ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
/** HIST-30: two names are the same name: the one is the other whole, by the same matching. */
export function namesEqual(a, b) {
    const whole = numberText(b);
    return wholeNameAt(whole, a).some(([start, end]) => start === 0 && end === whole.length);
}
/** HIST-30: a longer name that holds `name` whole ("Kim Sample Jones" holds "Kim Sample"; "Mary-Kim Sample" doesn't). */
const holds = (longer, name) => !namesEqual(name, longer) && wholeNameAt(numberText(longer), name).length > 0;
/** HIST-30: a name is looked for only when it has two words or more and is no other teacher's, room's, program's or age group's. */
const nameUsable = (name, others) => nameWords(name).length > 1 && !others.some((o) => namesEqual(name, o));
/** HIST-32: an address character, which joined to an address makes it part of a longer one. */
const addressy = (ch) => ch !== undefined && /[\p{L}\p{N}._%+@-]/u.test(ch);
/**
 * HIST-32: where `address` is written whole in `text`, letter case ignored: no address character touches either end
 * (a full stop after it ends a sentence unless a letter or digit follows it: "kim@example.com.au" is another address).
 */
export function addressAt(text, address) {
    const found = [];
    const a = numberText(address);
    if (typeof text !== 'string' || !a) return found;
    const pattern = new RegExp(escaped(a), 'giu');
    for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
        const end = m.index + m[0].length;
        const after = pointAt(text, end);
        const joined = addressy(pointBefore(text, m.index)) || (after === '.' ? wordy(pointAt(text, end + 1)) : addressy(after));
        if (!joined) found.push([m.index, end]);
        else pattern.lastIndex = m.index + (text.codePointAt(m.index) > 0xffff ? 2 : 1);
    }
    return found;
}
/** HIST-32: a mobile is looked for only with 7 digits or more, so a short or odd one ("12", "-") never touches dates, times or names. */
export const mobileUsable = (mobile) => (numberText(mobile).match(/\p{Nd}/gu) ?? []).length >= 7;
/** HIST-32: where `mobile` is written in `text`, exactly as typed, with no digit touching either end. */
export function mobileAt(text, mobile) {
    const found = [];
    const m = numberText(mobile);
    if (typeof text !== 'string' || !m) return found;
    const digit = (ch) => ch !== undefined && /\p{Nd}/u.test(ch);
    for (let at = text.indexOf(m); at >= 0; at = text.indexOf(m, at + 1)) {
        if (!digit(pointBefore(text, at)) && !digit(pointAt(text, at + m.length))) found.push([at, at + m.length]);
    }
    return found;
}
/**
 * HIST-26, HIST-32: the whole address a request came from: the one inside <...> when the sender has one, else the whole
 * sender, spaces at either end left out, in small letters ('' for none).
 */
export function senderAddress(from) {
    const text = numberText(from);
    const inside = /<([^<>]*)>/.exec(text);
    return numberText(inside ? inside[1] : text).toLowerCase();
}
/**
 * HIST-30, HIST-32: `text` with what `look` says is the person's written over, left to right, never inside another's:
 * each of their names (`names`, each { name, shields }) where it stands whole and not within one of its shields (a longer
 * name holding it, written whole there) as "Former teacher"; each address (`addresses`) and mobile (`mobiles`) where
 * written whole as "(removed)". Text anyone typed only; the same in every keeper.
 */
export function takeOut(text, { names = [], addresses = [], mobiles = [] }) {
    if (typeof text !== 'string' || !text) return text;
    const found = [];
    for (const { name, shields } of names) {
        const guarded = shields.flatMap((s) => wholeNameAt(text, s));
        for (const [start, end] of wholeNameAt(text, name)) if (!guarded.some(([s, e]) => start < e && end > s)) found.push([start, end, FORMER]);
    }
    for (const a of addresses) for (const [start, end] of addressAt(text, a)) found.push([start, end, REMOVED]);
    for (const m of mobiles) for (const [start, end] of mobileAt(text, m)) found.push([start, end, REMOVED]);
    found.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
    let out = '';
    let at = 0;
    for (const [start, end, put] of found) {
        if (start < at) continue; // within one already written over
        out += text.slice(at, start) + put;
        at = end;
    }
    return out + text.slice(at);
}
/** HIST-28: the ids an entry's record names: its own, and every lookup in its values before and after. */
function idsNamed(r) {
    const ids = new Set([r.id]);
    for (const values of [r.before, r.after]) {
        for (const [field, v] of Object.entries(values && typeof values === 'object' ? values : {})) if (NAMES_ONE.has(field) && typeof v === 'string') ids.add(v);
    }
    return ids;
}
/** HIST-30, HIST-32: every value a teacher's record held of `field`: `now`, then each before and after in `entries` (that location's history), trimmed, none blank. */
function heldBy(teacherId, field, now, entries) {
    const values = [now];
    for (const e of entries) for (const r of e.records) if (r.o === 'Kvell_Teacher__c' && r.id === teacherId) values.push(r.before?.[field], r.after?.[field]);
    return [...new Set(values.filter((v) => typeof v === 'string' || typeof v === 'number').map(numberText).filter(Boolean))];
}
/** DATA-82: every name, address and mobile a person has or had at each of their jobs (`[record, that location's entries]`), each once. */
const knownOf = (jobs) => Object.fromEntries(['Name', 'Email__c', 'Mobile__c'].map((field) => [field, [...new Set(jobs.flatMap(([t, entries]) => heldBy(t.Id, field, t[field], entries)))]]));
/** HIST-30: why a person's name isn't looked for, in the answer's words, or '' when it is. */
function nameLeftBecause(name, { otherNow, otherBefore, placesNow, placesBefore }, { word, aWord }) {
    if (nameWords(name).length < 2) return "Kvell can't tell a name of one word from other people's";
    if (otherNow.some((o) => namesEqual(name, o))) return `another ${word('teacher', 'teacher')} here has the same name`;
    if (otherBefore.some((o) => namesEqual(name, o))) return `another ${word('teacher', 'teacher')} here had the same name`;
    if (placesNow.some((p) => namesEqual(name, p))) return `${aPlaceSaid(word, aWord)} here has the same name`;
    if (placesBefore.some((p) => namesEqual(name, p))) return `${aPlaceSaid(word, aWord)} here had the same name`;
    return '';
}
/** HIST-34: the records whose name may hold a person's (rooms, programs, age groups), in the order the answer names them: list, object, the word for one. */
export const PLACES = [
    ['rooms', 'Kvell_Room__c', 'room'],
    ['programs', 'Kvell_Program__c', 'program'],
    ['ageGroups', 'Kvell_Age_Group__c', 'ageGroup']
];
/** HIST-30: every name a room, program or age group had in `entries` (that location's history): each Name before and after, trimmed, none blank. */
function placeNamesBefore(entries) {
    const values = [];
    for (const e of entries) for (const r of e.records) if (PLACES.some(([, o]) => o === r.o)) values.push(r.before?.Name, r.after?.Name);
    return [...new Set(values.filter((v) => typeof v === 'string' || typeof v === 'number').map(numberText).filter(Boolean))];
}
/**
 * HIST-30, HIST-32, HIST-34: what an erasure looks for in other text (takeOut's `look`), from what the person has or had at
 * any of their jobs (`known`, as knownOf gives it; of this record alone, unless given) and the location's other teachers (now and before, `others`), rooms, programs and age groups (now, `places`,
 * each { kind, name } in PLACES order; before, from `entries`): each of their full names used (nameUsable) with the longer
 * names that hold it as its shields; their addresses and mobiles (mobileUsable) that no other teacher here has or had.
 * `left` is why their name now isn't used ('' when it is), in the words of `said` (sayer's); `stillIn`, the places whose name now holds a name used; `kept`,
 * what is knowingly left: an earlier name of theirs not used, an earlier place name holding a name used, an address or
 * mobile of theirs another teacher here has or had.
 */
export function lookFor(person, { others, places, entries, known = knownOf([[person, entries]]), said = sayer(() => null) }) {
    const otherNow = others.map((o) => numberText(o.Name)).filter(Boolean);
    const otherBefore = others.flatMap((o) => heldBy(o.Id, 'Name', null, entries));
    const placesNow = places.map((p) => p.name);
    const placesBefore = placeNamesBefore(entries);
    const theirs = [...otherNow, ...otherBefore, ...placesNow, ...placesBefore];
    const own = known.Name;
    const names = own.filter((n) => nameUsable(n, theirs)).map((name) => ({ name, shields: theirs.filter((s) => holds(s, name)) }));
    const holdsOne = (placeName) => names.some(({ name }) => holds(placeName, name));
    const otherAddresses = new Set(others.flatMap((o) => heldBy(o.Id, 'Email__c', o.Email__c, entries)).map((a) => a.toLowerCase()));
    const allAddresses = known.Email__c;
    const addresses = allAddresses.filter((a) => !otherAddresses.has(a.toLowerCase()));
    const otherMobiles = new Set(others.flatMap((o) => heldBy(o.Id, 'Mobile__c', o.Mobile__c, entries)));
    const allMobiles = known.Mobile__c.filter(mobileUsable);
    const mobiles = allMobiles.filter((m) => !otherMobiles.has(m));
    const current = numberText(person.Name);
    const kept = {
        earlierName: own.some((n) => !namesEqual(n, current) && !nameUsable(n, theirs)),
        earlierPlace: placesBefore.some((p) => holdsOne(p) && !placesNow.some((x) => namesEqual(p, x))),
        shared: addresses.length < allAddresses.length || mobiles.length < allMobiles.length
    };
    const stillIn = places.filter((p) => holdsOne(p.name));
    return { names, addresses, mobiles, left: nameLeftBecause(current, { otherNow, otherBefore, placesNow, placesBefore }, said), stillIn, kept };
}
/** HIST-34: the digits 0 to 9 of `text`, all else left out. */
const digitsOf = (text) => String(text ?? '').replace(/[^0-9]/g, '');
/**
 * HIST-34: whether `text`, after the erasure, still holds one of `mobiles` (those looked for) written another way: its
 * digits 0 to 9, all else left out, hold the mobile's digits (7 or more).
 */
export function writtenAnotherWay(text, mobiles) {
    if (typeof text !== 'string' || !text) return false;
    const all = digitsOf(text);
    return mobiles.some((m) => digitsOf(m).length >= 7 && all.includes(digitsOf(m)));
}
/** HIST-34: what an erasure knowingly leaves, in the answer's words and this order (the one sentence that says them). */
export const KEPT = [
    ['earlierName', 'a name they had before'],
    ['earlierPlace', ({ word, aWord }) => `their name in what ${aPlaceSaid(word, aWord)} was called before`],
    ['shared', ({ word }) => `an email address or mobile another ${word('teacher', 'teacher')} also has`],
    ['unknownSender', "requests from senders Kvell can't link to them"],
    ['otherForm', 'their mobile written another way']
];
/** "a", "a and b", "a, b and c". */
const listed = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
/** HIST-34: how many places the answer names before counting the rest. */
const NAMED_PLACES = 3;
/**
 * HIST-30, HIST-34: what an erasure's answer says after "Erased a person's details.", '' for nothing: why their name was left (`left`), the rooms,
 * programs and age groups whose name still holds it (`stillIn`, three named in the center's words, then "and N more"),
 * with the screen each is renamed in (rooms and age groups in Rooms, in the center's word; programs in Calendar), and one
 * sentence of what else was knowingly left (`kept`, KEPT's order). `word` and `aWord` are the center's words (sayer's).
 * `elsewhere`, in a department whoever erased may not open, nothing is said of who or what else is there: no place is named, and
 * all else left is one sentence, whatever it is.
 */
function leftSaid({ left, stillIn, kept }, { word, aWord }, elsewhere) {
    const said = [];
    if (left && !elsewhere) said.push(`Their name was left in messages, notes and history lines: ${left}.`);
    if (stillIn.length && elsewhere) {
        said.push('Their name is still in the name of a room, program or age group. Someone who opens that department can rename it.');
    } else if (stillIn.length) {
        const kindWord = { room: word('room', 'room'), program: word('program', 'special program'), ageGroup: word('ageGroup', 'age group') };
        const named = stillIn.slice(0, NAMED_PLACES).map((p) => `the ${kindWord[p.kind]} ${p.name}`);
        if (stillIn.length > NAMED_PLACES) named.push(`${stillIn.length - NAMED_PLACES} more`);
        const rooms = word('rooms', 'rooms');
        const screens = [];
        if (stillIn.some((p) => p.kind !== 'program')) screens.push(rooms.charAt(0).toUpperCase() + rooms.slice(1));
        if (stillIn.some((p) => p.kind === 'program')) screens.push('Calendar');
        said.push(`Their name is still in ${listed(named)}. Rename ${stillIn.length === 1 ? 'it' : 'them'} in ${listed(screens)}. ${stillIn.length === 1 ? 'Messages and history that mention it keep the old name.' : 'Messages and history that mention them keep the old names.'}`);
    }
    const phrases = KEPT.filter(([key]) => kept[key]).map(([, words]) => (typeof words === 'string' ? words : words({ word, aWord })));
    if (elsewhere) {
        if (left || phrases.length) said.push('Their name or some of their details may still be in other text there. Someone who opens that department can look.');
    } else if (phrases.length) said.push(`Some of their details may still be in other text: ${listed(phrases)}.`);
    return said.join(' ');
}
/** An erasure's whole answer, of someone with one job. */
export const erasedSaid = (look, said, elsewhere = false) => [`${ERASE_LABEL}.`, leftSaid(look, said, elsewhere)].filter(Boolean).join(' ');
/** Why someone found from People and access isn't erased, whatever the reason: each would tell something of a department's schedule. */
const NOT_YET = `This person can't be erased yet. Their department has to make them inactive and clear what is still planned. ${NOTHING_ERASED}`;
const NOT_YET_HERE = `This person's details can't be erased yet. ${NOTHING_ERASED}`;
/** DATA-82: said when it is another of their jobs that changed, and nothing of which. */
const CHANGED_SINCE = `Something about this person changed since you opened it. ${NOTHING_ERASED}`;
/** DATA-82: what was left at a department whoever erased may not open, whatever it is. */
const LEFT_ELSEWHERE = "Their name or some of their details may still be in text you can't open. Someone who opens it can look.";
const CHANGED_ELSEWHERE = `Something about this person changed since you looked. Please find them again. ${NOTHING_ERASED}`;
/** Said to a super admin once a person is erased, when someone removed from Kvell has that name: whether the two are one person, only people know. */
const SAME_NAME_REMOVED = 'Someone with this name was removed from Kvell. If it is the same person, take their name out there too.';
/** HIST-26: a request linked to nobody is the person's when its sender's whole address is one of theirs (`addresses`, as lookFor gives them). */
const sentByThem = (values, addresses) => Boolean(values) && !values.Teacher__c && addresses.some((a) => a.toLowerCase() === senderAddress(values.From__c));
/**
 * HIST-26, HIST-27: the teacher a removed record belonged to last, as its history says (the last Teacher__c any of its
 * values gave it, before then after, entry by entry; null when none ever named one: linked to nobody), and whether it
 * was then a request linked to nobody whose last sender (From__c, found the same way) is the person; undefined when the
 * history never holds the record.
 */
function lastHeld(o, recordId, entries, addresses) {
    let found = false;
    let teacher = null;
    let from = null;
    for (const e of entries) {
        for (const r of e.records) {
            if (r.o !== o || r.id !== recordId) continue;
            found = true;
            for (const values of [r.before, r.after]) {
                if (!values || typeof values !== 'object') continue;
                if ('Teacher__c' in values) teacher = values.Teacher__c ?? null;
                if ('From__c' in values) from = values.From__c ?? null;
            }
        }
    }
    return found ? { teacher, theirs: o === 'Kvell_Request__c' && sentByThem({ Teacher__c: teacher, From__c: from }, addresses) } : undefined;
}
/**
 * HIST-30, DATA-83: a room's need lines as stored (`Needs__c`, JSON text) with each line's name as `put` makes it; the same
 * text when none changes. Text that isn't a list of lines is gone through whole.
 */
function inLines(text, put) {
    let lines;
    try {
        lines = JSON.parse(text);
    } catch {
        return put(text);
    }
    if (!Array.isArray(lines) || !lines.every(isRecord)) return put(text);
    let changed = false;
    const next = lines.map((line) => {
        if (typeof line.name !== 'string') return line;
        const name = put(line.name);
        if (name === line.name) return line;
        changed = true;
        return { ...line, name };
    });
    return changed ? JSON.stringify(next) : text;
}
/** `values` (a record's, or an entry's before or after) with `fields` it holds set to what `put` makes of them; the same object when none changes. */
function rewrite(values, fields, put) {
    if (!values || typeof values !== 'object') return values;
    let next = values;
    for (const f of fields) {
        if (!(f in values)) continue;
        const v = f === 'Needs__c' ? inLines(values[f], put) : put(values[f]);
        if (v !== values[f]) next = { ...next, [f]: v };
    }
    return next;
}
/** HIST-26: a message not yet sent (neither Sent nor Discarded) is set aside, so nothing of an erased person waits in "To send". */
const unsent = (m) => m.Status__c !== 'Sent' && m.Status__c !== 'Discarded';
const NOT_FOR_ERASED = "That is for a person whose details were erased, so nothing can be changed for them. Nothing was saved.";
const NOT_UNDONE_ERASED = "That change belongs to a person whose details were erased, so it can't be undone. Nothing was undone.";
const NOT_UNDONE_ERASING = "Erasing a person's details can't be undone. Nothing was undone.";
const REMOVED_SINCE = 'That was removed by someone else. Nothing was saved.'; // ACT-7, D170: as KvellAnswers.REMOVED_SINCE
const changed = (message) => new Answer('changed', message);

const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------- access, in a center moved over (docs/engineering/access-door.md) ----------
const NO_ACCESS = "You don't have access to Kvell. Please ask whoever manages it at your center.";
const NOT_SET_UP = "People and access isn't set up here.";
const IN_PEOPLE = "That's in People and access now.";
/** Why a change to access isn't saved, in words ("Nothing was saved." follows). */
const WHY = {
    notAUser: NO_ACCESS,
    notAllowed: "You can't make that change.",
    gone: "That isn't there any more. Please reload the page.",
    unknownPerson: "That person can't be given access. They need to sign in to Kvell once first.",
    badDates: 'Please check the dates.',
    already: 'They already have that, or someone has already asked for it.',
    tooMany: 'Too many requests are waiting already. Some have to be decided or withdrawn first.',
    loop: "A department can't go under itself.",
    whichPerson: 'Please say whether this is someone new or another sign-in of someone here.',
    lastSuperAdmin: 'Kvell needs at least one super admin. Make someone else a super admin first.',
    namesSomeone: 'A title is what the position is called, not who holds it.',
    aboutYou: 'Some of this is about you, so another super admin has to say they have seen it. If the other super admins have left, remove them first.',
    unreadable: "That didn't go through. Please reload the page and try again.",
    shown: 'Something changed since you opened this. Please look at it again.',
    oneSuperAdmin: 'This leaves one super admin, who will decide alone.'
};
/** `already`, of a name to take out. */
const NAME_IS_OUT = 'Their name was taken out already.';
const notSaved = (kind, why, words = WHY[why]) => ({ ok: false, kind, why, message: `${words} Nothing was saved.` });
const listIn = (x) => (Array.isArray(x) ? x : []);
/** Fields of an access record as they were, each `[its name there, its name here]`; one it never had is left out. */
const asWas = (r, ...fields) => Object.fromEntries(fields.map((f) => (Array.isArray(f) ? f : [f, f])).filter(([f]) => r[f] !== undefined).map(([f, name]) => [name, r[f]]));
const REQUESTED = ['Want', 'Part', 'Position', 'Under', 'User', 'SameAs', 'From', 'To', 'AskedBy', 'AskedAt'];
/** The same JSON, whatever order the fields come in. */
function same(a, b) {
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b;
    const keys = Object.keys(a);
    return Array.isArray(a) === Array.isArray(b) && keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}

// ---------- one person with several jobs (docs/engineering/access-one-person.md) ----------
const ONLY_HERE = ' Put back here only: their other jobs keep the change.';
/** DATA-81: what is one for all of a person's jobs, and what each is called in the line a history gains. */
const DETAILS = { Name: 'name', Email__c: 'email', Mobile__c: 'mobile', [NUMBER]: 'ID number' };
/** Which of a person's details a teacher's entry changed: a card sends those it leaves as they were, too. */
const changedDetails = (e) => (e.o === 'Kvell_Teacher__c' && e.op === 'update' ? Object.keys(DETAILS).filter((f) => numberText(e.before?.[f]) !== numberText(e.after?.[f])) : []);
/** Each said whatever the reason, so it tells nobody what is in a department they don't open. */
const NOT_JOINED = "These two can't be joined here. Nothing was saved.";
const NOT_APART = "This can't be taken apart here. Nothing was saved.";
/** Said to whoever takes two people apart, of details changed while they were joined (DATA-81): `words`, what they are called. */
const stayAlike = (words) =>
    words.length === 1
        ? `Their ${words[0]} was changed while they were joined, and is the same on their cards. Change it where it belongs to the other person.`
        : `Their ${listed(words)} were changed while they were joined, and are the same on their cards. Change them where they belong to the other person.`;
const NUMBER_STAYS = "This ID number can't be changed here.";
const NUMBER_CHANGED = 'ID number changed';
const JOB_FIELDS = ['Person', 'Job', 'By', 'At', 'Number'];

// ---------- when a job takes someone (docs/engineering/access-taken.md) ----------
const NOT_KEPT = "These times couldn't be kept. Nothing was saved.";
const PLANS = ['Kvell_Cover__c', 'Kvell_Day_Change__c', 'Kvell_Usual_Block__c', 'Kvell_Meeting__c']; // one person's own plans: they move nobody else
const OF_ONE_DAY = ['Kvell_Cover__c', 'Kvell_Day_Change__c'];
const MOVES_NOBODY = ['Kvell_Override__c', 'Kvell_Request__c', 'Kvell_Message__c', 'Kvell_Message_Template__c', 'Kvell_Daily_Count__c', 'Kvell_Calendar_Event__c'];
const WHOLE_DAY = 1440;
/** A time as a record holds it, in minutes; null for one blank or that isn't one. */
const minutesAt = (v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d(:00(\.0{1,3})?Z?)?$/.test(v) ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5)) : null);
const earliest = (dates) => dates.reduce((a, b) => (b < a ? b : a));
/** Whether a change gave this field another value: a step may hold fields it leaves as they were. */
const alters = (e, field) => e.before?.[field] !== e.after?.[field];
/** Whether someone's job is there on a date (R5). */
const activeOn = (t, date) => Boolean(t.Active__c) && !(t.Inactive_From__c && t.Inactive_From__c <= date) && !(t.First_Day__c && t.First_Day__c > date);

// ---------- moving a center over (docs/engineering/access-move.md) ----------
const MOVE_GROUP = 'peopleAndAccess';
const MOVE_LABEL = 'Who can open this is in People and access now';
const NOT_UNDONE_MOVING = "Moving to People and access can't be undone. Nothing was undone.";
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** Whether this computer knows the time zone. */
function isZone(zone) {
    if (!isId(zone)) return false;
    try {
        new Intl.DateTimeFormat('en-CA', { timeZone: zone });
        return true;
    } catch {
        return false;
    }
}
const dayIn = (timeZone, at) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(at));

/** Someone removed: their entry, there once, or undefined. */
function removedIn(users, id) {
    const entry = onlyEntry(users, id);
    return entry?.Removed === true && isId(entry.Person) ? entry : undefined;
}
/** The ids of every sign-in of this person. */
const signInsOf = (users, person) => new Set(users.filter((u) => u.Person === person && isId(u.Id)).map((u) => u.Id));
/** When this person was last removed, by whichever of their sign-ins; null when the access record doesn't say. */
function lastRemoved(access, person) {
    const signIns = signInsOf(entriesOf(access.users), person);
    return entriesOf(access.record).filter((e) => e.What === 'removed' && signIns.has(e.User)).at(-1)?.At ?? null;
}
/** The part a request to hold, let in or move is for. */
const partOf = (access, r) => (r.Want === 'hold' ? onlyEntry(entriesOf(access.positions), r.Position)?.Part : r.Part);

/** What a request shows whoever decides on it, from the records as they are kept. */
function shownOf(access, r, day) {
    const [parts, users, positions, letIns] = ['parts', 'users', 'positions', 'letIns'].map((list) => entriesOf(access[list]));
    const part = partOf(access, r);
    const opens = r.Want === 'super' ? [] : parts.filter((p) => chainOf(parts, p.Id)?.has(part)).map((p) => p.Id);
    const shown = { opens, to: [], who: null, person: r.SameAs ?? null, removedAt: null, users: null };
    if (r.Want === 'place') {
        const [above, own] = [chainOf(parts, r.Under), chainOf(parts, r.Part)];
        const gained = (id) => Boolean(above?.has(id)) && !own?.has(id);
        const lasts = (e) => isBlank(e.To) || (isDate(e.To) && e.To >= day);
        const theirs = (id) => (e) => e.User === id && lasts(e);
        const gains = ({ Id }) => positions.some((p) => gained(p.Part) && entriesOf(p.Holders).some(theirs(Id))) || letIns.some((l) => gained(l.Part) && theirs(Id)(l));
        shown.to = users.filter((u) => userWhoCounts(users, u.Id) && gains(u)).map((u) => u.Id);
        return shown;
    }
    shown.to = isBlank(r.User) ? [] : [r.User];
    const gone = removedIn(users, r.User);
    if (userWhoCounts(users, r.User)) shown.who = 'user';
    else if (gone) shown.who = 'removed';
    else if (isId(r.User) && !users.some((u) => u.Id === r.User)) shown.who = isBlank(r.SameAs) ? 'new' : 'sameAs';
    const person = (gone ?? (shown.who === 'sameAs' ? removedIn(users, r.SameAs) : undefined))?.Person;
    if (person !== undefined) shown.removedAt = lastRemoved(access, person);
    if (shown.who === 'new') shown.users = listIn(access.users).length;
    return shown;
}

/** "13:05:00.000Z" or "13:05" as minutes, for comparing times. */
function minutes(value) {
    const m = /^(\d{2}):(\d{2})/.exec(value ?? '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function clock(value) {
    const total = minutes(value);
    if (total === null) return '';
    const h = Math.floor(total / 60);
    return `${h % 12 === 0 ? 12 : h % 12}:${String(total % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
const spoken = (start, end) => `${clock(start)} to ${clock(end)}`;

/** ACT-7: hours and minutes on a 24-hour clock, maybe with Salesforce's zero seconds; as a Salesforce Time. */
function wallClock(value) {
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d(:00(\.0{1,3})?Z?)?$/.test(value)) {
        throw refused(`"${value}" isn't a time. Use hours and minutes, like 09:30.`);
    }
    return `${value.slice(0, 5)}:00.000Z`;
}

const dayNumber = (date) => Date.parse(`${date}T00:00:00Z`) / 86400000;

/** R27, as R23: a placed day runs on its date, and weekly until its last date, except the days taken off. */
export function runsOn(d, day) {
    if (!d || !day || !d.Date__c) return false;
    const skipped = typeof d.Skipped_Dates__c === 'string' ? d.Skipped_Dates__c.split(/[,;\s]+/) : [];
    if (skipped.some((s) => s.trim() === day)) return false;
    if (day === d.Date__c) return true;
    const until = d.Repeat_Until__c;
    return Boolean(until) && day > d.Date__c && day <= until && (dayNumber(day) - dayNumber(d.Date__c)) % 7 === 0;
}

/**
 * A door over `records` (changed in place, so a test can add to them between calls).
 * `start`: the clock's first time (ms); `me`: the signed-in admin's id, whom a call is from unless it names
 * another (`{ by }`, as every call may); a door several admins share (cloudflare/) has none, and every
 * call must say; `users`: { id: first name }, every
 * Kvell admin there is; `overseers`: the ids of those who open every location; `left`: the ids in `users`
 * of those who are Kvell admins no longer. `clock` (ms now, as Date.now) keeps the door's time with a real
 * one, in whole seconds as Salesforce does; `saved` is what `state()` gave, for a door kept somewhere
 * (windows/, cloudflare/), and its history. `users` and `overseers` may be added to later, as admins arrive; taking someone's name out takes it out of `users` and `emails`.
 * `emails`: { id: the email they sign in with }, where the part knows one, to tell two people of one name apart; added to likewise.
 * A center whose `saved` holds `access`, whatever it is, is moved over, and stays so.
 */
export function memoryDoor(records = {}, { start = Date.UTC(2026, 11, 7, 14, 0), me = 'u1', users = {}, overseers = [me], left = [], clock = null, saved = null, emails = {} } = {}) {
    for (const key of Object.values(LISTS)) records[key] = records[key] ?? [];
    // The center's last ID number (DATA-64): kept apart from the location records, with the state.
    let idLast = lastOf(saved?.idLast);
    // DATA-66: teachers with no ID number are numbered as the keeper opens what it kept, oldest first (the order
    // kept), each the next number after the center's last.
    {
        let last = idLast;
        const waiting = records.teachers.filter((t) => !numberText(t[NUMBER]) && !t[ERASED]); // DATA-67: never an erased person
        if (waiting.length) {
            const taken = new Set(records.teachers.map((t) => numberText(t[NUMBER]).toLowerCase()));
            for (const t of waiting) {
                do last += 1; while (taken.has(String(last)) && last < LAST_MAX);
                taken.add(String(last));
                records.teachers[records.teachers.indexOf(t)] = { ...t, [NUMBER]: String(last) };
            }
            idLast = Math.min(last, LAST_MAX);
        }
    }
    // Whole seconds, as Salesforce keeps its times, whatever `start` is given: a read's `seen` is taken in
    // whole seconds, so a record stamped part way through a second would look newer than the read that
    // followed its own save, and the admin's next change be refused over their own (D93, TEACH-4).
    let time = Math.floor((saved?.time ?? start) / 1000) * 1000;
    let n = saved?.n ?? 0;
    const touchedAt = new Map(saved?.touched ?? []); // record id -> { at (ms), by }
    const rewritten = new Set(); // ids of entries the erasure rewrote since the keeper last kept them (HIST-27)
    let rollbackErase = null; // puts back what the erasure under way changed besides the lists
    const history = saved?.history ?? []; // newest last: { id, label, area, action, group, records, byId, by, at, undoes }
    // HIST-21: record id -> the location it was at, for every record removed (through the door, or
    // outside it as `saved.removed` says), as Salesforce's recycle bin keeps them. A door kept before
    // this was kept learns it from its history.
    const removed = new Map(saved?.removed ?? history.flatMap((e) => e.records.filter((r) => r.op === 'delete').map((r) => [r.id, e.location ?? null])));
    /** The clock moved on by `step` ms, and never behind the real one when there is one. */
    const tick = (step) => {
        time = clock ? Math.max(time + step, Math.floor(clock() / 1000) * 1000) : time + step;
    };
    let access = saved?.access;
    let movedOver = access !== undefined; // the move (`moveOver`) alone makes it so, and nothing takes it back
    let joined = saved?.joined; // who has several jobs, a row a job; not there until the first two are joined
    let was = null; // for the change under way: the lists and `joined` as they were before it
    let words = {};
    let actor = null; // the admin the call under way is from, for that call only (`as`)
    let here = null; // the location the change under way is at

    const now = () => new Date(time).toISOString();
    const listOf = (o) => records[LISTS[o]];
    const find = (o, id) => listOf(o).find((r) => r.Id === id);
    // ---------- ID numbers (DATA-64, DATA-65) ----------
    let madeLast = 0; // the highest number this change made, kept as the center's last when the change ends
    const lastMade = () => Math.max(madeLast, idLast);
    /** The teacher (other than `except`) of the center, at any location, active or not, holding `number`. */
    const holderOf = (number, except) => records.teachers.find((t) => t.Id !== except && numberText(t[NUMBER]) !== '' && sameNumber(t[NUMBER], number) && !givesUpNumber(t));
    /** DATA-81: whether another job of this person got a new number in the change under way, which this one gets at its end: the old one is nobody's. */
    function givesUpNumber(t) {
        const had = (id) => numberText(was?.lists.teachers.find((x) => x.Id === id)?.[NUMBER]);
        return jobsWith(t.Id).some(({ Job }) => {
            const has = numberText(find('Kvell_Teacher__c', Job)?.[NUMBER]);
            return has !== numberText(t[NUMBER]) && has !== had(Job);
        });
    }
    /** DATA-64: the next plain whole number after the last made, skipping any a teacher holds. */
    function nextNumber(reserved = new Set()) {
        let n = lastMade() + 1;
        while (n <= LAST_MAX && (holderOf(String(n), null) || reserved.has(String(n)))) n += 1;
        if (n > LAST_MAX) throw refused(NO_MORE);
        madeLast = n;
        return String(n);
    }
    /** DATA-65: refused when another teacher holds `number`, naming them unless their location can't be opened by this admin. */
    function notHeld(number, except) {
        const first = holderOf(number, except);
        if (!first) return;
        // Of one person's jobs, the one this admin can open, so nothing says there is another.
        const other = jobsWith(first.Id).map((r) => find('Kvell_Teacher__c', r.Job)).find((t) => t && opensHolderOf('teachers', t)) ?? first;
        const c = records.centers.find((x) => x.Id === other.Center__c);
        const who = (movedOver ? opensHolderOf('teachers', other) : !c || opens(actor, c)) ? nameOf('Kvell_Teacher__c', other.Id) : `Another ${word('teacher', 'teacher')}`;
        throw refused(`${who} already has ID number ${numberText(first[NUMBER])}.`); // `other` may not have it yet (DATA-81)
    }
    /** DATA-72: while someone has several jobs, the number of one of them isn't changed by itself, nor by Undo. */
    function numberStays(value, id, current, nothing) {
        if (numberText(value) !== numberText(current) && jobsWith(id).length) throw refused(`${NUMBER_STAYS} ${nothing}`);
    }
    /** A teacher's number set to `value` (a record `id` already holding `current`): checked, and as it is kept. */
    function numberSet(value, id, current) {
        if (!changesEveryJob(id)) numberStays(value, id, current, 'Nothing was saved.');
        const v = numberText(value);
        if (v === '') throw refused(needsANumber(word));
        if (!sameNumber(v, current)) notHeld(v, id);
        return v;
    }
    /** DATA-64: the center's last, kept with the state once the change's steps are done: no record is written or stamped. */
    function keepLast() {
        idLast = Math.max(idLast, madeLast);
        madeLast = 0;
    }
    /** DATA-64: a file's last number (a step's `idLast`) raises the center's last; one that isn't a whole number of at most 15 digits refuses the change. */
    function fileLast(v) {
        if (v === undefined) return;
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > LAST_MAX) throw refused('That change couldn\'t be made. Nothing was saved.');
        madeLast = Math.max(madeLast, v);
    }
    // R45: a teacher's center, in the rules' words, for the weeks of its cycle.
    const centerOf = (teacherId) => ruleCenter(find('Kvell_Center__c', find('Kvell_Teacher__c', teacherId)?.Center__c) ?? find('Kvell_Center__c', here));
    const modified = (r) => touchedAt.get(r?.Id)?.at ?? 0;
    const { word, aWord } = sayer(() => words);
    // A name saved as a number reads as its digits, as the Rust keeper holds it (as text).
    const nameText = (record) => (record?.Name == null ? null : String(record.Name));
    const nameOf = (o, id) => (nameText(find(o, id)) ?? '').trim() || '(no name)';
    const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : 'a change');

    /**
     * Who a call is from (CLOUD-3). A door several admins share is built with no `me`, so a call there
     * that doesn't say is a mistake in its caller, never taken as anyone's.
     */
    function asking(by) {
        if (by == null) throw new Error('Kvell\'s door was asked without saying which admin is asking.');
        return by;
    }

    /** One call, from `by` (CLOUD-3): every call says who it is from, and nothing of who it was is kept after it. */
    function as(by, call) {
        actor = asking(by);
        try {
            return call();
        } finally {
            actor = null;
        }
    }
    /** The same, for a call that doesn't move the clock: moved over, no day that is over decides who may. */
    const asToday = (by, call) => as(by, () => {
        if (movedOver) tick(0);
        return call();
    });

    function zone() {
        const center = records.centers.find((c) => c.Id === here);
        try {
            new Intl.DateTimeFormat('en-US', { timeZone: center?.Time_Zone__c });
            return center?.Time_Zone__c || 'UTC';
        } catch {
            return 'UTC';
        }
    }

    /** "at 9:12 AM" today on the center's clock, otherwise "on Tue, Dec 8 at 9:12 AM". */
    function when(at) {
        const timeZone = zone();
        const day = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(ms));
        const hour = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(at)).replace(/\s/g, ' ');
        if (day(at) === day(time)) return `at ${hour}`;
        return `on ${new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(at))} at ${hour}`;
    }

    function who(r) {
        const by = touchedAt.get(r?.Id)?.by;
        if (by === actor) return 'You';
        return users[by] ?? 'Someone';
    }

    /** "Jordan changed Infants 3 at 9:12 AM since you opened it. Nothing was saved." */
    function changedText(r, label, nothing = 'Nothing was saved.') {
        return `${who(r)} changed ${label} ${when(modified(r))}${nothing === 'Nothing was undone.' ? ' after your change. ' : ' since you opened it. '}${nothing}`;
    }

    // ---------- access, in a center moved over (docs/engineering/access-door.md) ----------

    /** Today where the center is, "YYYY-MM-DD"; null, which every answer is a no to, when its zone can't be read. */
    function today() {
        if (!isId(access?.zone)) return null; // none given would be this computer's own
        try {
            return new Intl.DateTimeFormat('en-CA', { timeZone: access.zone }).format(new Date(time));
        } catch {
            return null;
        }
    }

    /** The access records with those turned off as removed, but for every sign-in of whoever `named` is, to be removed or have their name taken out. */
    function handedOver(named) {
        if (!Array.isArray(access?.users) || !left.length) return access;
        const person = onlyEntry(entriesOf(access.users), named)?.Person;
        const off = (u) => isRecord(u) && left.includes(u.Id) && !(isId(person) && u.Person === person);
        return { ...access, users: access.users.map((u) => (off(u) ? { ...u, Removed: true } : u)) };
    }

    /** `after`, made from what was `handed` over, with each Removed only the handing over had set as it is kept. */
    function putBack(handed, after) {
        if (handed === access) return after;
        const users = after.users.map((u, i) => {
            if (handed.users[i] === access.users[i]) return u; // someone added, or handed over as kept
            const { Removed } = access.users[i];
            return Removed === undefined ? Object.fromEntries(Object.entries(u).filter(([f]) => f !== 'Removed')) : { ...u, Removed };
        });
        return { ...after, users };
    }

    const asked = (person, action) => may(handedOver(), person, action, today());
    const counts = (person) => userWhoCounts(entriesOf(handedOver()?.users), person) !== undefined;

    /** An id no access record holds, and the number it is made from. */
    function freeId() {
        const taken = new Set(['parts', 'users', 'positions', 'letIns', 'requests'].flatMap((list) => entriesOf(access?.[list])).concat(entriesOf(joined)).flatMap((e) => [e.Id, e.Person]));
        let next = n + 1;
        while (taken.has(`new-${next}`)) next += 1;
        return { id: `new-${next}`, next };
    }
    function takeId() {
        const { id, next } = freeId();
        n = next;
        return id;
    }

    /** What the change would make of the access records, `id` being the new id it may use. */
    function tryAccess(change, id) {
        if (halfText(change)) return { ok: false, why: 'unreadable' };
        const known = Object.entries(users).filter(([Id]) => !left.includes(Id)).map(([Id, Name]) => ({ Id, Name }));
        const handed = handedOver(['remove', 'eraseName'].includes(change?.do) ? change.user : undefined);
        const titleNames = change?.do === 'addPosition' && namesSomeone(change.title, everyone().map((p) => p.name));
        const done = accessAfter(handed, actor, change, { day: today(), at: now(), id, known, titleNames, toSee: toSee(access?.record).at(-1) ?? null, aboutYou: change?.do === 'seen' && isToSeeAbout(access, actor) });
        return done.ok ? { ...done, center: putBack(handed, done.center) } : done;
    }

    /**
     * Who opens each of these parts today, each once, and which way: in charge of it, by a position above it, or let in by hand, the first
     * that is so. The question's to say each time, asked of the records whole, then without the let-ins, and then with every part apart.
     */
    function openersOf(parts) {
        const day = today();
        const handed = handedOver();
        const held = { ...handed, letIns: [] };
        const apart = { ...held, parts: entriesOf(handed.parts).map((p) => ({ ...p, Under: null })) };
        const opens = (center, id, part) => may(center, id, { do: 'open', part }, day) === 'yes';
        return parts.map((part) => {
            const all = entriesOf(handed.users).map((u) => u.Id).filter((id) => opens(handed, id, part))
                .map((id) => ({ id, how: opens(apart, id, part) ? 'inCharge' : opens(held, id, part) ? 'above' : 'letIn' }));
            return { part, people: ['inCharge', 'above', 'letIn'].flatMap((how) => all.filter((p) => p.how === how)) };
        });
    }

    /** A part with its name: a department's is its location's. */
    function namedPart(p) {
        const c = records.centers.find((x) => x.Id === p.Id);
        return { ...p, Name: (c ? c.Name : p.Name) ?? null };
    }

    /**
     * What someone may see of People and access: 'all' of it (a super admin), 'one' when they are the only one there is and nothing
     * waits there for them, what they may 'ask' for, or 'none'.
     */
    function peopleAndAccess(by) {
        if (asked(by, { do: 'runAccess' }) === 'yes') return isOneAdmin() ? 'one' : 'all';
        return entriesOf(access?.parts).some((p) => asked(by, { do: 'ask', part: p.Id }) === 'yes') ? 'ask' : 'none';
    }

    /** One department, one person among the users, no request waiting, nothing done from the account to be seen, and nobody new who could sign in but those the move left out. */
    function isOneAdmin() {
        if (records.centers.length !== 1 || entriesOf(access.requests).length || toSee(access.record).length) return false;
        const kept = entriesOf(access.users).filter((u) => !removedIn(access.users, u.Id));
        if (kept.some((u) => !userWhoCounts(entriesOf(access.users), u.Id))) return false;
        const known = [...entriesOf(access.users).map((u) => u.Id), ...listIn(access.leftOut), ...left];
        return new Set(kept.map((u) => u.Person)).size === 1 && Object.keys(users).every((id) => known.includes(id));
    }

    /** Everyone the door or the access records know, and how each stands, as kept. */
    function everyone() {
        const kept = entriesOf(access?.users);
        const standing = (id) => {
            if (removedIn(kept, id)) return 'removed';
            const there = kept.some((u) => u.Id === id);
            if (there && !userWhoCounts(kept, id)) return 'unclear';
            if (left.includes(id)) return 'off';
            return there ? 'user' : 'new';
        };
        const ids = new Set([...Object.keys(users), ...kept.map((u) => u.Id).filter(isId)]);
        // Someone whose name was taken out is named only once they can sign in again; until then nothing tells them from another but the day they were removed.
        const erased = (id) => {
            const entry = removedIn(kept, id);
            return entry?.Erased === true ? { erased: true, removedAt: lastRemoved(access, entry.Person) } : {};
        };
        const nameHere = (id) => (Object.hasOwn(users, id) && !(left.includes(id) && erased(id).erased) ? users[id] : null) ?? null;
        const people = [...ids].map((id) => ({ id, name: nameHere(id), standing: standing(id), ...erased(id) }));
        const named = new Map();
        for (const p of people) named.set(p.name, (named.get(p.name) ?? 0) + 1);
        // Two of one name are told apart by the email each signs in with; nobody else's is given.
        const email = (p) => (p.name !== null && named.get(p.name) > 1 && Object.hasOwn(emails, p.id) ? emails[p.id] : null);
        return people.map((p) => (email(p) ? { ...p, email: email(p) } : p));
    }

    /** Forgets the name and email of every sign-in of whoever `user` is. A new sign-in of theirs, let in or not, is known again. */
    function forget(user) {
        for (const id of signInsOf(entriesOf(access.users), onlyEntry(entriesOf(access.users), user)?.Person)) {
            delete users[id];
            delete emails[id];
        }
    }

    /** What a location added or removed does to the access records, kept with one entry in their record. */
    function accessKept(lists, What, fields) {
        access = { ...access, ...lists, record: [...listIn(access.record), { At: now(), By: actor, What, ...fields }] };
    }
    function listsReadable() {
        if (['parts', 'users', 'positions', 'letIns', 'requests', 'record'].some((list) => !isBlank(access[list]) && !Array.isArray(access[list]))) throw refused(`${WHY.unreadable} Nothing was saved.`);
    }
    /** ACCESS-69: a location added starts open to whoever added it, and nobody else. */
    function partAdded(Part) {
        listsReadable();
        if (entriesOf(access.parts).some((p) => p.Id === Part)) throw refused(`${WHY.unreadable} Nothing was saved.`);
        const LetIn = takeId();
        const parts = [...listIn(access.parts), { Id: Part, Under: null }];
        const letIns = [...listIn(access.letIns), { Id: LetIn, User: actor, Part, From: today(), To: null }];
        accessKept({ parts, letIns }, 'addedPart', { Part, LetIn });
    }
    /** ACCESS-48: a location removed takes its part, and everything given or asked for there, with it. */
    function partRemoved(Part, Name) {
        listsReadable();
        if (entriesOf(access.parts).some((p) => p.Under === Part)) throw refused('Another department is under this one. Move it first. Nothing was saved.');
        const at = (e) => e.Part === Part;
        const positions = entriesOf(access.positions).filter(at);
        const ids = new Set(positions.map((p) => p.Id).filter(isId));
        const goes = { parts: (p) => p.Id === Part, positions: at, letIns: at, requests: (r) => at(r) || r.Under === Part || ids.has(r.Position) };
        const went = {
            Positions: positions.map((p) => asWas(p, ['Id', 'Position'], 'Title')),
            Holders: positions.flatMap((p) => entriesOf(p.Holders).map((h) => ({ ...asWas(p, ['Id', 'Position']), ...asWas(h, 'User', 'From', 'To') }))),
            LetIns: entriesOf(access.letIns).filter(at).map((l) => asWas(l, ['Id', 'LetIn'], 'User', 'Part', 'From', 'To')),
            Requests: entriesOf(access.requests).filter(goes.requests).map((r) => asWas(r, ...REQUESTED.filter((f) => r[f] !== null)))
        };
        const lists = Object.entries(goes).filter(([list]) => Array.isArray(access[list])).map(([list, going]) => [list, access[list].filter((e) => !isRecord(e) || !going(e))]);
        accessKept(Object.fromEntries(lists), 'removedPart', { Part, Name: Name ?? null, ...Object.fromEntries(Object.entries(went).filter(([, entries]) => entries.length)) });
    }

    /** The access records without the `names` an erasure looks for (lookFor), in the only places that hold words someone typed: a position's title, a part's name, and the entries that copied them. */
    function accessWithout(names) {
        const look = { names, addresses: [], mobiles: [] };
        const take = (text) => (typeof text === 'string' ? takeOut(text, look) : text);
        const taken = (list, field) => (Array.isArray(list) ? list.map((r) => (isRecord(r) ? rewrite(r, [field], take) : r)) : list);
        const entry = (e) => {
            if (!isRecord(e) || !['addedPosition', 'removedPart', 'moved'].includes(e.What)) return e;
            if (e.What === 'moved') return { ...e, ...('Parts' in e ? { Parts: taken(e.Parts, 'Name') } : {}), ...('Positions' in e ? { Positions: taken(e.Positions, 'Title') } : {}) };
            if (e.What === 'addedPosition') return rewrite(e, ['Title'], take);
            const next = rewrite(e, ['Name'], take);
            return Array.isArray(e.Positions) ? { ...next, Positions: taken(e.Positions, 'Title') } : next;
        };
        const lists = { parts: taken(access.parts, 'Name'), positions: taken(access.positions, 'Title'), record: Array.isArray(access.record) ? access.record.map(entry) : access.record };
        return { ...access, ...Object.fromEntries(Object.entries(lists).filter(([list]) => list in access)) };
    }

    // ---------- moving a center over (docs/engineering/access-move.md) ----------

    /**
     * Who there is and who opens what today, by the rules that decide it today, as `move` takes them, and what it makes of the
     * `answers`, with `id` the new id. `old`: whoever holds the old permission and has never signed in, `{ id, name, email }`; `came`:
     * the ids of those who opened Kvell since the move was opened. `text` is what the page's mark is a digest of.
     */
    function moveNow(answers, { old, came }, id) {
        const zoneOf = (zone) => (isZone(zone) ? zone : null);
        const given = isRecord(answers) && 'Zone' in answers && typeof answers.Zone === 'string' ? { ...answers, Zone: zoneOf(answers.Zone) } : answers;
        const Locations = records.centers.map((c) => ({ Id: c.Id, Name: nameText(c), Zone: zoneOf(c.Time_Zone__c) })).sort((a, b) => byText(a.Id, b.Id));
        const zones = new Set(Locations.map((l) => l.Zone));
        const zone = (zones.size === 1 ? Locations[0].Zone : null) ?? (isRecord(given) ? given.Zone : null) ?? null;
        const clock = isZone(zone) ? zone : 'UTC'; // an answer that isn't one is `move`'s to refuse
        const day = dayIn(clock, time);

        const waiting = new Map(old.map((p) => [p.id, p]));
        const known = (of, person) => (Object.hasOwn(of, person) ? of[person] : null);
        const holds = (person) => overseers.includes(person) || waiting.has(person);
        const keys = [...chosen].map((key) => [key, records.centers.find((c) => key.startsWith(`${c.Id} `))]).filter(([, c]) => c);
        const ids = new Set([...Object.keys(users), ...waiting.keys(), ...overseers, ...records.centers.map((c) => c.OwnerId), ...keys.map(([key, c]) => key.slice(c.Id.length + 1))].filter(isId));
        const last = new Map(history.map((e) => [e.byId, e.at]));
        const People = [...ids].sort(byText).map((person) => ({
            Id: person, Name: known(users, person) ?? waiting.get(person)?.name ?? null, Email: known(emails, person) ?? waiting.get(person)?.email ?? null,
            Uses: 'unknown', Through: [], Old: holds(person), Mail: false, Runner: person === actor,
            CameIn: came.includes(person), Changed: last.has(person) ? dayIn(clock, Date.parse(last.get(person))) : null
        }));
        const how = (person, c) => [['old', holds(person)], ['owns', c.OwnerId === person], ['everyone', !c.Only_People_Chosen__c], ['chosen', chosen.has(`${c.Id} ${person}`)]].filter(([, so]) => so).map(([reason]) => reason);
        const Opens = Locations.flatMap(({ Id }) => {
            const c = records.centers.find((x) => x.Id === Id);
            return People.filter((p) => opensToday(p.Id, c) || waiting.has(p.Id)).map((p) => ({ User: p.Id, Location: Id, How: how(p.Id, c) }));
        });
        const facts = { Locations, People, Opens, Unusable: [], Shares: [] };
        const answer = move(facts, given, { day, at: now(), id, by: actor, account: 'cloudflare' });
        const lasting = People.map(({ Id, Name, Email, Uses, Through, Old, Mail, Runner }) => ({ Id, Name, Email, Uses, Through, Old, Mail, Runner })); // people go on working between the look and the yes
        return { facts, answer, day, text: JSON.stringify([{ ...facts, People: lasting }, given, answer.Opens ?? null]) };
    }

    /**
     * The newest entry of the access record, from the place `from` on, that changed whether `user` opens `location`: it gave or took them
     * something there or above it, by any sign-in of theirs, removed them, added or removed the location, or moved a part it is under.
     */
    function whatChanged(user, location, from) {
        const listed = entriesOf(access.users);
        const person = onlyEntry(listed, user)?.Person;
        const signIns = new Set([user, ...(isId(person) ? signInsOf(listed, person) : [])]);
        const chain = chainOf(entriesOf(access.parts), location);
        const above = (part) => part === location || Boolean(chain?.has(part));
        const partAt = (x) => (isBlank(x.Position) ? x.Part : onlyEntry(entriesOf(access.positions), x.Position)?.Part);
        const theirs = (x) => signIns.has(x.User) && above(partAt(x));
        const changed = (e) => {
            if (e.What === 'addedPart' || e.What === 'removedPart') return e.Part === location;
            if (e.What === 'removed') return signIns.has(e.User);
            if (e.What === 'approved' && e.Want === 'place') return above(e.Part);
            return (e.What === 'approved' || e.What === 'ended') && [e, ...entriesOf(e.Holders), ...entriesOf(e.LetIns)].some(theirs);
        };
        const found = listIn(access.record).slice(from).filter((e) => isRecord(e) && changed(e)).at(-1);
        return found ? { At: found.At, By: found.By, What: found.What } : null;
    }

    // ---------- locations (D119, D126) ----------

    const chosen = new Set(saved?.chosen ?? []); // `${location} ${person}`: the people chosen (ACCESS-43)
    const opens = (person, c) => (movedOver ? asked(person, { do: 'open', part: c.Id }) === 'yes' : opensToday(person, c));
    const opensToday = (person, c) => !c.Only_People_Chosen__c || overseers.includes(person) || c.OwnerId === person || chosen.has(`${c.Id} ${person}`);
    const open = () => records.centers.filter((c) => opens(actor, c));
    const GONE = () => `That ${word('location', 'location')} isn't available. Please reload the page.`;
    const byName = () => open().sort((a, b) => (a.Name ?? '').localeCompare(b.Name ?? '') || (a.Id < b.Id ? -1 : 1));
    /** The location a record of `list` belongs to, or undefined when it doesn't say. */
    function locationOf(list, r) {
        if (list === 'centers') return r.Id;
        if (OWN.has(list)) return r.Center__c;
        const [parents, id] = r.Special_Day__c ? ['specialDays', r.Special_Day__c] : r.Teacher__c ? ['teachers', r.Teacher__c] : ['rooms', r.Room__c];
        return records[parents].find((x) => x.Id === id)?.Center__c;
    }
    /** Moved over: whether whoever asks opens the location of a record of `list`; one that can't be found is the only one's. */
    function opensHolderOf(list, r) {
        const at = locationOf(list, r);
        const c = records.centers.find((x) => x.Id === at) ?? (records.centers.length === 1 ? records.centers[0] : null);
        return c !== null && opens(actor, c);
    }
    /** Whether whoever asks has no location to open, rather than none being there yet (ACCESS-47). */
    const shutOut = () => !open().length && (records.centers.length > 0 || (movedOver && !counts(actor)));

    function arrive(named, nothing) {
        const all = open();
        const found = named ? all.find((c) => c.Id === named) : all.length === 1 ? all[0] : null;
        if (!found && named) throw refused(`${GONE()} ${nothing}`);
        if (shutOut()) throw refused(`${NO_ACCESS} ${nothing}`);
        if (!found && !records.centers.length) throw refused(`Please set up your center first, in Setup. ${nothing}`);
        if (!found) throw refused(`That didn't go through. Please reload the page and try again. ${nothing}`);
        here = found.Id;
    }

    /** ACCESS-47, HIST-22: a location is begun from one that can be opened, or when there is none at all. */
    function mayBegin(named) {
        if (movedOver && !(counts(actor) && today())) throw refused(`${NO_ACCESS} Nothing was saved.`);
        const all = open();
        if (named ? all.some((c) => c.Id === named) : !records.centers.length) return;
        throw refused(!all.length && records.centers.length ? `${NO_ACCESS} Nothing was saved.` : `That didn't go through. Please reload the page and try again. Nothing was saved.`);
    }

    /** ACCESS-43: who may open a location. */
    function whoOpens(step, seen) {
        if (movedOver) throw refused(`${IN_PEOPLE} Nothing was saved.`);
        if (step.id !== here) throw refused(`That belongs to another ${word('location', 'location')}. Nothing was saved.`);
        const current = held('Kvell_Center__c', step.id, step.name || 'It');
        if (modified(current) > seen) throw changed(changedText(current, step.name || 'It'));
        if (!overseers.includes(actor)) throw refused(`Only a Kvell overseer can change who can open this ${word('location', 'location')}. Nothing was saved.`);
        const before = {};
        const after = {};
        if (typeof step.everyone === 'boolean') {
            before.everyone = !current.Only_People_Chosen__c;
            after.everyone = step.everyone;
            write('Kvell_Center__c', step.id, { Only_People_Chosen__c: !step.everyone });
        } else if (step.add) {
            if (!(step.add in users) || left.includes(step.add)) throw refused('That person isn\'t a Kvell admin. Nothing was saved.');
            chosen.add(`${step.id} ${step.add}`);
            after.added = step.add;
        } else {
            if (step.remove === current.OwnerId) {
                // The overseer putting the owner out becomes it.
                Object.assign(before, { owner: step.remove });
                Object.assign(after, { owner: actor });
                write('Kvell_Center__c', step.id, { OwnerId: actor });
            }
            chosen.delete(`${step.id} ${step.remove}`);
            after.removed = step.remove;
        }
        return entry('Kvell_Center__c', step.id, 'whoOpens', step.name || 'It', before, after);
    }

    /** DATA-67: that a person is erased is only ever set by erasing them, or by a file that says so. */
    const notErasedByHand = (o, field, nothing = 'Nothing was saved.') => {
        if (o === 'Kvell_Teacher__c' && field === ERASED) throw refused(`That can't be set here. ${nothing}`);
    };

    const notWhoOpens = (o, field, nothing = 'Nothing was saved.') => {
        if (o === 'Kvell_Center__c' && (field === 'OwnerId' || field === 'Only_People_Chosen__c')) throw refused(movedOver ? `${IN_PEOPLE} ${nothing}` : `Who can open this ${word('location', 'location')} is changed in Setup. ${nothing}`);
    };

    /**
     * HIST-21: every record `named` touches or points at (any id anywhere in it) must belong here, or
     * have been here when it was removed (its step then says so in its own words). One named where a
     * record is (NAMES_ONE, NAMES_MANY) that is nowhere is refused in the same words, so nothing is
     * given away. A ref to what the change itself makes ('@...') is not a record yet.
     */
    function stay(named, nothing = 'Nothing was saved.') {
        if (!records.centers.length) return;
        const several = records.centers.length > 1; // with one, every record is its
        const elsewhere = () => refused(`That belongs to another ${word('location', 'location')}. ${nothing}`);
        const said = new Set();
        const naming = new Set();
        const gather = (v, key) => {
            if (typeof v === 'string') {
                said.add(v);
                if (NAMES_ONE.has(key) && v && !v.startsWith('@')) naming.add(v);
            } else if (Array.isArray(v)) v.forEach((x) => (NAMES_MANY.has(key) ? gather(x, 'id') : gather(x)));
            else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => gather(x, k));
        };
        gather(named);
        const known = new Set();
        for (const list of Object.values(LISTS)) {
            for (const r of records[list]) {
                if (!said.has(r.Id)) continue;
                if (several && locationOf(list, r) !== here) throw elsewhere();
                known.add(r.Id);
            }
        }
        for (const [id, at] of removed) {
            if (!said.has(id) || known.has(id)) continue;
            if (several && at !== here) throw elsewhere();
            known.add(id);
        }
        for (const id of naming) if (!known.has(id)) throw elsewhere();
    }

    const ownsField = (o) => OWN.has(LISTS[o]) && records.centers.length > 1;

    function stamp(r) {
        touchedAt.set(r.Id, { at: time, by: actor });
    }

    /**
     * ACT-7 (D170): nothing made or changed (Undo included) points at a record someone removed; as
     * Salesforce refuses it, in the same plain words KvellDoor gives that refusal.
     */
    function notAtRemoved(fields) {
        for (const [field, value] of Object.entries(fields)) {
            if (field.endsWith('__c') && NAMES_ONE.has(field) && typeof value === 'string' && removed.has(value)) throw refused(REMOVED_SINCE);
        }
    }

    /** DATA-62 (D234): a record as it would be saved, refused in the words of the first of Salesforce's rules it breaks. */
    function meetsSalesforce(o, r) {
        const breaks = salesforceRefuses(o, r);
        if (breaks) throw refused(breaks);
    }

    /**
     * KIND-8, KIND-9: a location's department sheet, as it would be saved over `before` (null when it is being added):
     * never changed once it has rooms or teachers, and only one Kvell knows.
     */
    function meetsSheet(o, before, after) {
        if (o !== 'Kvell_Center__c') return;
        const name = (r) => String(r?.Sheet__c ?? '').trim();
        if (name(before) === name(after)) return;
        const theirs = (list) => records[list].some((r) => records.centers.length < 2 || locationOf(list, r) === before.Id);
        if (before && (theirs('rooms') || theirs('teachers'))) {
            throw refused(`This ${word('location', 'location')} has ${word('rooms', 'rooms')} or ${word('teachers', 'teachers')}, so its department sheet can't be changed. Nothing was saved.`);
        }
        if (name(after) && !SHEETS.has(name(after))) throw refused(UNKNOWN_SHEET);
    }

    /** A new record: its Id is always the door's own, never one in `fields` (as Salesforce gives it). */
    function insert(o, fields) {
        notAtRemoved(fields);
        meetsSalesforce(o, fields);
        meetsSheet(o, null, fields);
        const r = { ...fields, Id: `new-${++n}` };
        if (CREATED.includes(o)) Object.assign(r, { CreatedDate: now(), CreatedById: actor, CreatedBy: { FirstName: users[actor] ?? null, Name: users[actor] ?? null } });
        listOf(o).push(r);
        stamp(r);
        return r;
    }

    function remove(o, id) {
        const r = find(o, id);
        // With one location, a record needn't say it is there: it is noted under that one all the same.
        if (r) removed.set(id, locationOf(LISTS[o], r) ?? (records.centers.length === 1 ? records.centers[0].Id : null));
        records[LISTS[o]] = listOf(o).filter((x) => x.Id !== id);
    }

    function write(o, id, fields) {
        notAtRemoved(fields);
        const list = listOf(o);
        const at = list.findIndex((r) => r.Id === id);
        meetsSalesforce(o, { ...list[at], ...fields });
        meetsSheet(o, list[at], { ...list[at], ...fields });
        list[at] = { ...list[at], ...fields };
        stamp(list[at]);
        return list[at];
    }

    const entry = (o, id, op, name, before, after) => ({ o, id, op, name, before, after });
    const without = ({ Id, CreatedDate, CreatedById, CreatedBy, ...fields }) => fields; // eslint-disable-line no-unused-vars

    function resolve(value, made) {
        if (typeof value === 'string' && value.startsWith('@')) {
            if (!(value.slice(1) in made)) throw refused('That didn\'t go through. Please reload the page and try again.');
            return made[value.slice(1)];
        }
        return value;
    }

    function objectOf(step) {
        if (!LISTS[step.o]) throw refused('That change couldn\'t be made. Nothing was saved.');
        return step.o;
    }

    /** HIST-19: a cover is made only by a cover step, and never changed in place. */
    function notACover(o) {
        if (o === 'Kvell_Cover__c') throw refused(`To change a ${word('cover', 'cover')}, remove it and assign a new one. Nothing was saved.`);
    }

    function held(o, id, label, nothing = 'Nothing was saved.') {
        const r = find(o, id);
        if (!r) throw changed(`${label} was removed by someone else. ${nothing}`);
        return r;
    }

    // ---------- a change ----------

    function run(change, seen) {
        const steps = Array.isArray(change.steps) ? change.steps : [];
        if (!steps.length) throw refused('There was nothing to save.');
        here = null;
        madeLast = 0;
        // A change that begins by adding a location happens at the new one (create).
        if (steps[0].op !== 'create' || steps[0].o !== 'Kvell_Center__c') arrive(change.location, 'Nothing was saved.');
        else mayBegin(change.location);
        stay(steps);
        forNobodyErased(steps);
        standInsWhole(steps);
        if (change.group?.startsWith('file:') && !steps.every((s) => s.op === 'fill' || (s.op === 'create' && s.o === 'Kvell_Center__c'))) {
            throw refused('That change couldn\'t be made. Nothing was saved.'); // FILE-10, as KvellDoor.onlyOpening
        }
        if (steps[0].op === 'removeLocation') return removeLocation(steps, seen);
        const touched = [];
        const made = {};
        const takenOff = new Set();
        let { label } = change;
        for (const step of steps) {
            const already = touched.length;
            if (step.op === 'cover') touched.push(cover(step, seen, made));
            else if (step.op === 'create') touched.push(create(step, made));
            else if (step.op === 'fill') touched.push(...fill(step, change.group, made));
            else if (step.op === 'update') {
                if (step.o === 'Kvell_Program_Day__c') touched.push(...programDayChanged(step, seen, made, takenOff));
                touched.push(update(step, seen, made));
            } else if (step.op === 'delete') touched.push(...del(step, seen, takenOff));
            else if (step.op === 'links') touched.push(...links(step, seen, made));
            else if (step.op === 'whoOpens') {
                touched.push(whoOpens(step, seen));
                if (touched.at(-1).after.owner) label += ', and took over as its owner';
            }
            else throw refused('That change couldn\'t be made. Nothing was saved.');
            // IMPORT-15: what an import's row made or changed keeps the file and row it came from.
            if (typeof step.from === 'string') for (const t of touched.slice(already)) t.from = step.from;
        }
        stay(touched); // what the steps took with them, too
        keepLast();
        notToldSince(touched, seen); // DATA-79
        const entryId = log(label, change.area, change.action, change.group, touched, null, change.from);
        detailsToEveryJob(touched, seen); // DATA-81
        return { ok: true, entryId, ids: made };
    }

    /** ACT-7, ACCESS-38, HIST-4, HIST-16: a cover checked, then checked against what changed since. */
    function cover(step, seen, made) {
        const { teacherId, roomId, programId, date } = step;
        if (!teacherId) throw refused(`Choose ${aWord('teacher', 'teacher')}.`);
        if (roomId && programId) throw refused(`Choose ${aWord('room', 'room')} or ${aWord('program', 'special program')}, not both.`);
        if (!roomId && !programId) throw refused(`Choose ${aWord('room', 'room')}.`);
        if (!date) throw refused('Choose a date.');
        if (!step.start) throw refused('Choose a start time.');
        if (!step.end) throw refused('Choose an end time.');
        const start = wallClock(step.start);
        const end = wallClock(step.end);
        const teacher = find('Kvell_Teacher__c', teacherId);
        if (!teacher) throw refused(`That ${word('teacher', 'teacher')} is no longer available.`);
        // ACT-76 (D163): a stand-in names the absent teacher whose place they take: someone still there, and not themselves.
        const standsInFor = step.standsInFor ?? null;
        if (standsInFor && standsInFor === teacherId) throw refused(`Choose someone other than ${teacher.Name} to put in their place.`);
        if (standsInFor && !find('Kvell_Teacher__c', standsInFor)) throw refused(`That ${word('teacher', 'teacher')} is no longer available.`);
        if (standsInFor) standInStillAbsent(standsInFor, date, seen, step.standInBlocks);
        // ACT-82 (D175): nobody is put in their place for a time someone already stands in for them.
        const held = standsInFor && standInHeld(standsInFor, date, start, end);
        if (held) {
            throw refused(`${nameOf('Kvell_Teacher__c', held.Teacher__c)} is already in ${nameOf('Kvell_Teacher__c', standsInFor)}'s place on ${dayWordsOf(date)}, ${spoken(held.Start_Time__c, held.End_Time__c)}, so nobody else can be put in for that time. Nothing was saved.`);
        }
        const o = programId ? 'Kvell_Program__c' : 'Kvell_Room__c';
        const place = find(o, programId ?? roomId);
        if (!place) throw refused(`That ${programId ? word('program', 'special program') : word('room', 'room')} is no longer available.`);
        if (modified(place) > seen) throw changed(changedText(place, place.Name));
        if (programId) programDaysUnchanged(programId, place.Name, seen);
        const overlaps = (s, e) => minutes(s) < minutes(end) && minutes(e) > minutes(start);
        for (const other of records.covers) {
            if (other.Date__c !== date || !overlaps(other.Start_Time__c, other.End_Time__c) || modified(other) <= seen) continue;
            const same = other.Teacher__c === teacherId || (other.Room__c && other.Room__c === roomId) || (other.Program__c && other.Program__c === programId);
            if (!same) continue;
            const otherPlace = other.Program__c ? nameOf('Kvell_Program__c', other.Program__c) : nameOf('Kvell_Room__c', other.Room__c);
            if (other.Teacher__c === teacherId) {
                throw changed(`${teacher.Name} is already ${word('covering', 'covering')} ${otherPlace}, ${spoken(other.Start_Time__c, other.End_Time__c)}. ${who(other)} added it ${when(modified(other))}. Nothing was saved.`);
            }
            throw changed(`${nameOf('Kvell_Teacher__c', other.Teacher__c)} is now in ${place.Name}, ${spoken(other.Start_Time__c, other.End_Time__c)}. ${who(other)} added it ${when(modified(other))}. Nothing was saved.`);
        }
        // R36, R37: a block that repeats onto the date; availability places nobody.
        for (const b of records.usualBlocks) {
            if (b.Teacher__c !== teacherId || b.Kind__c === 'Available' || !blockAppliesOn(ruleBlock(b), date, centerOf(teacherId)) || !overlaps(b.Start_Time__c, b.End_Time__c) || modified(b) <= seen) continue;
            const at = b.Kind__c === 'Room' && b.Room__c ? `in ${nameOf('Kvell_Room__c', b.Room__c)}` : `on ${b.Kind__c === 'Break' ? word('break', 'break') : b.Kind__c === 'Planning' ? word('planning', 'planning time') : 'shift'}`;
            throw changed(`${who(b)} changed ${teacher.Name}'s ${word('usualSchedule', 'usual schedule')} ${when(modified(b))}. ${teacher.Name} is now ${at} at that time. Nothing was saved.`);
        }
        for (const a of records.absences) {
            if (a.Teacher__c !== teacherId || a.Date__c !== date || modified(a) <= seen) continue;
            // R39 (D174): an absence with one time counts as the shift it falls in, which only the rules work
            // out; the screen read before it was recorded, so it is said as a change, never as that time.
            if (!a.Start_Time__c !== !a.End_Time__c) {
                throw changed(`${who(a)} changed when ${teacher.Name} is ${word('absent', 'absent')} on ${dayWordsOf(date)} ${when(modified(a))} since you opened it. Nothing was saved.`);
            }
            if (a.Start_Time__c && !overlaps(a.Start_Time__c, a.End_Time__c)) continue;
            // Never the reason (D25).
            throw changed(`${teacher.Name} is now ${word('absent', 'absent')} at that time. ${who(a)} recorded it ${when(modified(a))}. Nothing was saved.`);
        }
        const fields = {
            Teacher__c: teacherId, ...(programId ? { Program__c: programId } : { Room__c: roomId }), Date__c: date, Start_Time__c: start, End_Time__c: end,
            ...(standsInFor ? { Stands_In_For__c: standsInFor } : {})
        };
        const c = insert('Kvell_Cover__c', fields);
        made[step.ref ?? 'cover'] = c.Id;
        return entry('Kvell_Cover__c', c.Id, 'create', step.name || `${teacher.Name} in ${place.Name}, ${spoken(start, end)}`, null, fields);
    }

    /**
     * ACT-79 (D163): a stand-in's covers come off together: a change removing some of one person's covers
     * in an absent teacher's place that day, but not all, is refused with where to take them out.
     */
    function standInsWhole(steps) {
        const going = new Set(steps.filter((st) => st.op === 'delete' && st.o === 'Kvell_Cover__c').map((st) => st.id));
        const key = (c) => `${c.Teacher__c}:${c.Stands_In_For__c}:${c.Date__c}`;
        const sets = new Set(records.covers.filter((c) => going.has(c.Id) && c.Stands_In_For__c).map(key));
        const rest = records.covers.find((c) => !going.has(c.Id) && c.Stands_In_For__c && sets.has(key(c)));
        if (!rest) return;
        const [y, m, d] = rest.Date__c.split('-').map(Number);
        const dayWords = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d, 12)));
        const absent = nameOf('Kvell_Teacher__c', rest.Stands_In_For__c);
        const name = nameOf('Kvell_Teacher__c', rest.Teacher__c);
        throw refused(`${name} is in ${absent}'s place on ${dayWords}, so their ${word('cover', 'cover')}s that day come off together. To take them out, choose "Take ${name} out of ${absent}'s place" in Coverage or in ${name}'s week. Nothing was saved.`);
    }

    /** ACT-82 (D175): a cover standing in for the absent teacher that day, overlapping the time given. */
    function standInHeld(absentId, date, start, end) {
        return records.covers.find((c) => c.Stands_In_For__c === absentId && c.Date__c === date && minutes(c.Start_Time__c) < minutes(end) && minutes(c.End_Time__c) > minutes(start));
    }

    function dayWordsOf(date) {
        const [y, m, d] = String(date).split('-').map(Number);
        return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d, 12)));
    }

    /**
     * ACT-78, ACT-82 (D163, D175): Undo puts a stand-in back only while the teacher whose place they
     * took is still absent the whole day, and only for a time nobody else stands in for them since.
     */
    function standInBackOnUndo(fields) {
        const absentId = fields.Stands_In_For__c;
        if (!absentId) return;
        const name = nameOf('Kvell_Teacher__c', fields.Teacher__c);
        const absentName = nameOf('Kvell_Teacher__c', absentId);
        const day = dayWordsOf(fields.Date__c);
        const whole = records.absences.some((a) => a.Teacher__c === absentId && a.Date__c === fields.Date__c && !a.Start_Time__c && !a.End_Time__c);
        if (!whole) throw refused(`${absentName} isn't ${word('absent', 'absent')} the whole day on ${day} any more, so ${name} can't be put back in their place. Nothing was undone.`);
        const held = standInHeld(absentId, fields.Date__c, fields.Start_Time__c, fields.End_Time__c);
        if (held && held.Teacher__c === fields.Teacher__c) throw refused(`${name} is already back in ${absentName}'s place on ${day}, ${spoken(held.Start_Time__c, held.End_Time__c)}. Nothing was undone.`);
        if (held) throw refused(`${nameOf('Kvell_Teacher__c', held.Teacher__c)} is in ${absentName}'s place on ${day}, ${spoken(held.Start_Time__c, held.End_Time__c)} now, so ${name} can't be put back in for that time. Nothing was undone.`);
    }

    /**
     * ACT-78 (D163): the teacher a stand-in takes the place of is still absent the whole day, and
     * neither their absences that day nor their usual schedule for it changed since the screen read them.
     */
    function standInStillAbsent(absentId, date, seen, blocksUsed) {
        const absentName = nameOf('Kvell_Teacher__c', absentId);
        const [y, m, d] = String(date).split('-').map(Number);
        const dayWords = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d, 12)));
        const theirs = records.absences.filter((a) => a.Teacher__c === absentId && a.Date__c === date);
        const since = theirs.find((a) => modified(a) > seen);
        if (since) {
            throw changed(`${who(since)} changed when ${absentName} is ${word('absent', 'absent')} on ${dayWords} ${when(modified(since))} since you opened it. Nobody was put in their place. Nothing was saved.`);
        }
        if (!theirs.some((a) => !a.Start_Time__c && !a.End_Time__c)) {
            throw refused(`${absentName} isn't ${word('absent', 'absent')} the whole day on ${dayWords} any more, so nobody can be put in their place. Nothing was saved.`);
        }
        // A block the screen worked their day out from that is no longer there for that day (removed since).
        const held = new Set(records.usualBlocks.filter((b) => b.Teacher__c === absentId && blockAppliesOn(ruleBlock(b), date, centerOf(absentId))).map((b) => b.Id));
        if (Array.isArray(blocksUsed) && blocksUsed.some((id) => !held.has(id))) {
            throw changed(`Part of ${absentName}'s ${word('usualSchedule', 'usual schedule')} for ${dayWords} was removed or moved since you opened it. Nobody was put in their place. Nothing was saved.`);
        }
        const block = records.usualBlocks.find((b) => b.Teacher__c === absentId && blockAppliesOn(ruleBlock(b), date, centerOf(absentId)) && modified(b) > seen);
        if (block) {
            throw changed(`${who(block)} changed ${absentName}'s ${word('usualSchedule', 'usual schedule')} ${when(modified(block))} since you opened it. Nobody was put in their place. Nothing was saved.`);
        }
    }

    /** HIST-16: any day the program is placed on, placed, changed or removed since the records were read. */
    function programDaysUnchanged(programId, programName, seen) {
        const text = (by, at) => `${by} changed the days ${programName} is placed on ${when(at)} since you opened it. Nothing was saved.`;
        const days = records.programDays.filter((d) => d.Program__c === programId);
        for (const d of days) if (modified(d) > seen) throw changed(text(who(d), modified(d)));
        const ids = new Set(days.map((d) => d.Id));
        for (const e of history) {
            if (Date.parse(e.at) <= seen || e.area !== 'Setup') continue;
            const ours = e.records.some((r) => r.o === 'Kvell_Program_Day__c' && (ids.has(r.id) || r.before?.Program__c === programId || r.after?.Program__c === programId));
            if (ours) throw changed(text(e.byId === actor ? 'You' : users[e.byId] ?? 'Someone', Date.parse(e.at)));
        }
    }

    function create(step, made) {
        const o = objectOf(step);
        notACover(o);
        if (o === 'Kvell_Center__c' && here) throw refused(`A new ${word('location', 'location')} is added on its own. Nothing was saved.`);
        const fields = {};
        for (const [field, value] of Object.entries(step.fields ?? {})) {
            if (field === 'Id') continue;
            notWhoOpens(o, field);
            notErasedByHand(o, field);
            fields[field] = resolve(value, made);
        }
        // ACCESS-44: one added while another exists is kept to the people chosen; its adder owns it.
        if (o === 'Kvell_Center__c') {
            Object.assign(fields, { Only_People_Chosen__c: records.centers.length > 0, OwnerId: actor });
            fileLast(step.idLast);
        }
        if (ownsField(o)) fields.Center__c = here;
        if (o === 'Kvell_Teacher__c') {
            // DATA-64, DATA-65: none given is the next number; one given is checked and kept without its outer spaces.
            const given = numberText(fields[NUMBER]);
            if (given) notHeld(given, null);
            fields[NUMBER] = given || nextNumber();
        }
        // The first of several: what was there before belonged to the only one there was.
        if (o === 'Kvell_Center__c' && records.centers.length === 1) {
            for (const list of OWN) records[list] = records[list].map((r) => ({ Center__c: records.centers[0].Id, ...r }));
            for (const [id, at] of removed) if (at === null) removed.set(id, records.centers[0].Id); // and what was removed from it
        }
        const r = insert(o, fields);
        if (o === 'Kvell_Center__c') here = r.Id;
        if (o === 'Kvell_Center__c' && movedOver) partAdded(r.Id);
        if (step.ref) made[step.ref] = r.Id;
        return entry(o, r.Id, 'create', step.name || o, null, fields);
    }

    /** What was done at a location: its history, but the line a move to People and access left there, which touched no record. */
    const doneAt = (location) => history.filter((e) => e.location === location && !(e.group === MOVE_GROUP && e.records.length === 0));

    /** As KvellDoor.onlyFrom: nothing done at this location but this admin opening this file. */
    function onlyFrom(location, group) {
        const there = doneAt(location);
        return there.length > 0 && there.every((e) => e.group === group && e.byId === actor);
    }

    /** FILE-10, as KvellDoor.untouchedFromFile. */
    function untouchedFromFile(location) {
        const last = doneAt(location).at(-1);
        if (!last?.group?.startsWith('file:') || !onlyFrom(location, last.group)) return false;
        const fromFile = new Set(doneAt(location).flatMap((e) => e.records).map((r) => r.id));
        // DATA-73: joining someone there counts as a change, which its history may not show.
        if (records.teachers.some((t) => t.Center__c === location && jobsWith(t.Id).length)) return false;
        // Here nothing but a request comes in any other way than this door.
        return records.requests.every((r) => r.Center__c !== location || fromFile.has(r.Id));
    }

    /** FILE-5, as KvellDoor.fill: one kind of record from a Kvell file, only into the location it made. */
    function fill(step, group, made) {
        if (!group?.startsWith('file:') || !onlyFrom(here, group)) {
            throw refused(`This ${word('location', 'location')} has been changed since, so the file can't be added to it. Nothing was saved.`);
        }
        const o = objectOf(step);
        const given = Array.isArray(step.records) ? step.records : [];
        if (o === 'Kvell_Center__c' || !given.length || given.length > 200) throw refused('That change couldn\'t be made. Nothing was saved.');
        // FILE-21: a teacher's number the file holds is kept unless a teacher (or an earlier row of the file) holds it. Those
        // kept are held first, then the rest (none given, or held) are given the next numbers, in the file's order.
        let numbers = [];
        const erasedGiven = o === 'Kvell_Teacher__c' ? given.map(({ fields }) => fields?.[ERASED] === true) : [];
        if (o === 'Kvell_Teacher__c') {
            const kept = new Set();
            numbers = given.map(({ fields }, i) => {
                const typed = numberText(fields?.[NUMBER]);
                if (erasedGiven[i]) return null; // DATA-67: an erased person stays with no number
                if (!typed || holderOf(typed, null) || kept.has(typed.toLowerCase())) return null;
                kept.add(typed.toLowerCase());
                return typed;
            });
            numbers = numbers.map((number, i) => (erasedGiven[i] ? null : number ?? nextNumber(kept)));
        }
        return given.map(({ ref, name, fields }, i) => {
            // As KvellDoor.fill: never the record's Id or location from the file; Salesforce gives the Id.
            const own = Object.fromEntries(Object.entries(fields ?? {}).filter(([field]) => field !== 'Id' && field !== 'Center__c'));
            if (o === 'Kvell_Teacher__c') own[NUMBER] = numbers[i];
            if (o === 'Kvell_Teacher__c' && !erasedGiven[i]) delete own[ERASED];
            // FILE-22: whatever a file says of an erased person, they come in with no details.
            if (erasedGiven[i]) Object.assign(own, Object.fromEntries(PERSON_FIELDS.map((f) => [f, null])), { Name: FORMER, Active__c: Boolean(own.Active__c && own.Inactive_From__c), [ERASED]: true }); // still counted in past weeks only by a date they left on
            const r = insert(o, { ...own, ...(ownsField(o) ? { Center__c: here } : {}) });
            made[ref] = r.Id;
            return { ...entry(o, r.Id, 'create', name || o, null, null), from: ref };
        });
    }

    function update(step, seen, made) {
        const o = objectOf(step);
        notACover(o);
        const label = step.name || o;
        const current = held(o, step.id, label);
        if (modified(current) > seen) throw changed(changedText(current, label));
        const before = {};
        const after = {};
        for (const [field, value] of Object.entries(step.fields ?? {})) {
            if (field === 'Id' || field === 'Center__c') continue;
            notWhoOpens(o, field);
            notErasedByHand(o, field);
            before[field] = current[field] ?? null;
            after[field] = resolve(value, made);
            if (o === 'Kvell_Teacher__c' && field === NUMBER) after[field] = numberSet(after[field], step.id, current[field]);
        }
        write(o, step.id, after);
        return entry(o, step.id, 'update', label, before, after);
    }

    /** ACCESS-48, as KvellDoor.removeLocation. */
    function removeLocation([step, ...more], seen) {
        if (more.length || step.id !== here) throw refused(`A ${word('location', 'location')} is removed on its own. Nothing was saved.`);
        if (open().length < 2) throw refused(`You can't remove your only ${word('location', 'location')}.`);
        const label = step.name || 'It';
        const current = held('Kvell_Center__c', step.id, label);
        if (modified(current) > seen) throw changed(changedText(current, label));
        const copy = untouchedFromFile(step.id);
        if (!copy && ['teachers', 'rooms', 'requests'].some((list) => records[list]?.some((r) => locationOf(list, r) === step.id))) {
            throw refused(`This ${word('location', 'location')} still has ${word('teachers', 'teachers')}, ${word('rooms', 'rooms')} or time-off requests, so it can't be removed.`);
        }
        if (movedOver) partRemoved(step.id, current.Name);
        for (const list of Object.keys(records).filter((l) => l !== 'centers')) {
            for (const r of records[list]) if (locationOf(list, r) === step.id) removed.set(r.Id, step.id);
        }
        const inside = Object.keys(records).filter((list) => list !== 'centers').map((list) => [list, records[list].filter((r) => locationOf(list, r) !== step.id)]);
        for (const [list, left] of inside) records[list] = left;
        remove('Kvell_Center__c', step.id);
        // ACCESS-48: its history goes with it, as on Salesforce. Last, so nothing after it can refuse the change.
        for (let i = history.length - 1; i >= 0; i--) if (history[i].location === step.id) history.splice(i, 1);
        return { ok: true, ids: {}, more: false };
    }

    function del(step, seen, takenOff) {
        const o = objectOf(step);
        if (o === 'Kvell_Center__c') throw refused(`A ${word('location', 'location')} is removed in Setup, on its own. Nothing was saved.`);
        if (takenOff.has(step.id)) return []; // a cover this change already took off with its program day (ACT-75)
        const label = step.name || o;
        const current = held(o, step.id, label);
        if (modified(current) > seen) throw changed(changedText(current, label));
        if (NEVER_REMOVED.has(o)) throw refused(notRemoved(word)); // ACCESS-3 (D232, D288): made inactive instead
        const out = [];
        if (o === 'Kvell_Program__c') {
            // ACT-68: never a program a cover staffs; its days go with it.
            if (records.covers.some((c) => c.Program__c === step.id)) {
                const cover = word('cover', 'cover');
                throw refused(`${label} still has ${cover}s. Remove them first, or make it inactive.`);
            }
            for (const d of records.programDays.filter((x) => x.Program__c === step.id)) {
                out.push(entry('Kvell_Program_Day__c', d.Id, 'delete', label, without(d), null));
                remove('Kvell_Program_Day__c', d.Id);
            }
        }
        if (o === 'Kvell_Program_Day__c') out.push(...coversTakenOff(current, null, seen, label, takenOff));
        if (o === 'Kvell_Special_Day__c') {
            for (const l of records.specialDayRooms.filter((x) => x.Special_Day__c === step.id)) {
                out.push(entry('Kvell_Special_Day_Room__c', l.Id, 'delete', label, without(l), null));
                remove('Kvell_Special_Day_Room__c', l.Id);
            }
        }
        if (o === 'Kvell_Age_Group__c') {
            // ROOMS-47: its room links go with it and the programs naming it are cleared, each kept for Undo.
            for (const l of records.roomAgeGroups.filter((x) => x.Age_Group__c === step.id)) {
                if (modified(l) > seen) throw changed(changedText(l, nameOf('Kvell_Room__c', l.Room__c)));
                out.push(entry('Kvell_Room_Age_Group__c', l.Id, 'delete', label, without(l), null));
            }
            for (const p of records.programs.filter((x) => x.Age_Group__c === step.id)) {
                if (modified(p) > seen) throw changed(changedText(p, p.Name));
                out.push(entry('Kvell_Program__c', p.Id, 'update', p.Name, { Age_Group__c: step.id }, { Age_Group__c: null }));
            }
            for (const r of out) {
                if (r.op === 'delete') remove(r.o, r.id);
                else write(r.o, r.id, r.after);
            }
        }
        out.push(entry(o, step.id, 'delete', label, without(current), null));
        remove(o, step.id);
        return out;
    }

    /** ACT-75: a placed day changed so it runs on fewer dates takes those dates' covers with it. */
    function programDayChanged(step, seen, made, takenOff) {
        const o = 'Kvell_Program_Day__c';
        const label = step.name || o;
        const current = held(o, step.id, label);
        if (modified(current) > seen) throw changed(changedText(current, label));
        const after = { ...current };
        for (const [field, value] of Object.entries(step.fields ?? {})) if (field !== 'Id') after[field] = resolve(value, made);
        return coversTakenOff(current, after, seen, label, takenOff);
    }

    function coversTakenOff(before, after, seen, label, takenOff) {
        const programId = before.Program__c;
        const first = before.Date__c;
        if (!programId || !first) return [];
        const still = after && after.Program__c === programId ? after : null;
        const last = before.Repeat_Until__c ?? first;
        const repeats = repeatsOn(before);
        const others = records.programDays.filter((d) => d.Program__c === programId && d.Id !== before.Id);
        const out = [];
        const sets = new Set();
        const gone = erasedIds();
        for (const c of records.covers.filter((x) => x.Program__c === programId && x.Date__c >= first && x.Date__c <= last)) {
            const day = c.Date__c;
            if (!runsOn(before, day) || runsOn(still, day) || others.some((d) => runsOn(d, day))) continue;
            if (ofErased(c, gone)) throw refused(pastCoversErased(programId, repeats)); // HIST-35
            const [y, m, d] = day.split('-').map(Number);
            const coverLabel = `${nameOf('Kvell_Teacher__c', c.Teacher__c)}'s ${word('cover', 'cover')} in ${label} on ${m}/${d}/${y}`;
            if (modified(c) > seen) throw changed(changedText(c, coverLabel));
            out.push(entry('Kvell_Cover__c', c.Id, 'delete', coverLabel, without(c), null));
            if (c.Stands_In_For__c) sets.add(`${c.Teacher__c}:${c.Stands_In_For__c}:${c.Date__c}`);
            remove('Kvell_Cover__c', c.Id);
            takenOff.add(c.Id);
        }
        // ACT-75, ACT-79 (D163): a stand-in's piece taken off takes the rest of that stand-in's day with it.
        for (const c of records.covers.filter((x) => x.Stands_In_For__c && sets.has(`${x.Teacher__c}:${x.Stands_In_For__c}:${x.Date__c}`) && !takenOff.has(x.Id))) {
            if (ofErased(c, gone)) throw refused(pastCoversErased(programId, repeats)); // HIST-35
            const [y, m, d] = c.Date__c.split('-').map(Number);
            const coverLabel = `${nameOf('Kvell_Teacher__c', c.Teacher__c)}'s ${word('cover', 'cover')} in ${nameOf('Kvell_Teacher__c', c.Stands_In_For__c)}'s place on ${m}/${d}/${y}`;
            if (modified(c) > seen) throw changed(changedText(c, coverLabel));
            out.push(entry('Kvell_Cover__c', c.Id, 'delete', coverLabel, without(c), null));
            remove('Kvell_Cover__c', c.Id);
            takenOff.add(c.Id);
        }
        return out;
    }

    /** HIST-5, DATA-6, DATA-8: a room's age groups or a special day's rooms become exactly those wanted. */
    function links(step, seen, made) {
        const rooms = step.kind === 'specialDayRooms';
        if (step.kind !== 'roomAgeGroups' && !rooms) throw refused('That change couldn\'t be made. Nothing was saved.');
        const parent = resolve(step.parent, made);
        const o = rooms ? 'Kvell_Special_Day_Room__c' : 'Kvell_Room_Age_Group__c';
        const [parentField, childField] = rooms ? ['Special_Day__c', 'Room__c'] : ['Room__c', 'Age_Group__c'];
        const label = step.name || o;
        const wanted = new Set((Array.isArray(step.wanted) ? step.wanted : []).map(String));
        const kept = new Set();
        const out = [];
        for (const l of listOf(o).filter((x) => x[parentField] === parent)) {
            if (modified(l) > seen) throw changed(changedText(l, label));
            if (wanted.has(l[childField]) && !kept.has(l[childField])) {
                kept.add(l[childField]);
                continue;
            }
            out.push(entry(o, l.Id, 'delete', label, without(l), null));
            remove(o, l.Id);
        }
        for (const child of wanted) {
            if (kept.has(child)) continue;
            const fields = { [parentField]: parent, [childField]: child, Unique_Key__c: `${parent}:${child}` };
            out.push(entry(o, insert(o, fields).Id, 'create', label, null, fields));
        }
        return out;
    }

    // ---------- undo (R15, HIST-8) ----------

    // ---------- erasing a person's details (HIST-25 to HIST-31) ----------

    /** The teachers of the location asked for that are erased. */
    const erasedIds = () => new Set(records.teachers.filter((t) => t[ERASED]).map((t) => t.Id));

    /** True when `r` is a record that belongs to, or stands in for, someone erased. */
    const ofErased = (r, gone) => gone.has(r.Id) || gone.has(r.Teacher__c) || gone.has(r.Stands_In_For__c);

    /** Whether a placed day repeats: it has a last date after its first (one before it runs once). */
    const repeatsOn = (d) => !!d.Repeat_Until__c && d.Repeat_Until__c > d.Date__c;

    /**
     * HIST-35: why a program's days can't be taken off when that would take off a cover of an erased person's, or one standing
     * in for them. "End its repeat instead." is said only when the placed day taken off (as it was before the change) repeats.
     */
    const pastCoversErased = (programId, repeats) =>
        `${nameOf('Kvell_Program__c', programId)} has past ${word('cover', 'cover')}s by a person whose details were erased, so those days can't be taken off.${repeats ? ' End its repeat instead.' : ''} Nothing was saved.`;

    /**
     * HIST-35: the program whose day the change takes off on `c`'s date, when `c` is a program's cover and a step of
     * `steps` removes or changes a day of that program that runs on that date, and whether that day repeats; else null.
     */
    const dayTakenOffWith = (c, steps) => {
        if (!c.Program__c) return null;
        const days = steps.filter((st) => (st.op === 'delete' || st.op === 'update') && st.o === 'Kvell_Program_Day__c');
        for (const st of days) {
            const d = records.programDays.find((x) => x.Id === st.id);
            if (d && d.Program__c === c.Program__c && runsOn(d, c.Date__c)) return { programId: c.Program__c, repeats: repeatsOn(d) };
        }
        return null;
    };

    /** DATA-67, HIST-29: a change that names a person erased, or a record of theirs, is refused. */
    function forNobodyErased(named) {
        const gone = erasedIds();
        if (!gone.size) return;
        const ids = new Set();
        const gather = (v, key) => {
            if (typeof v === 'string') {
                if (NAMES_ONE.has(key) && v) ids.add(v);
            } else if (Array.isArray(v)) v.forEach((x) => (NAMES_MANY.has(key) ? gather(x, 'id') : gather(x)));
            else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => gather(x, k));
        };
        gather(named);
        for (const id of ids) {
            if (gone.has(id)) throw refused(NOT_FOR_ERASED);
            for (const list of Object.values(LISTS)) {
                const r = records[list].find((x) => x.Id === id && ofErased(x, gone));
                if (!r) continue;
                // HIST-35: a cover of theirs named alongside its program's day taken off gets that day's words.
                const taken = list === 'covers' && Array.isArray(named) ? dayTakenOffWith(r, named) : null;
                throw refused(taken ? pastCoversErased(taken.programId, taken.repeats) : NOT_FOR_ERASED);
            }
        }
    }

    /** What is planned for `t` from `today` on, in words ("2 covers from today on and a one-day change"), or ''. */
    function planned(t, today) {
        const upTo = (r) => !r.Effective_Until__c || r.Effective_Until__c >= today;
        const found = [
            [records.covers.filter((c) => (c.Teacher__c === t.Id || c.Stands_In_For__c === t.Id) && c.Date__c >= today).length, 'a cover from today on', 'covers from today on'],
            [records.usualBlocks.filter((b) => b.Teacher__c === t.Id && upTo(b)).length, `${aWord('usualSchedule', 'usual schedule')} block`, `${word('usualSchedule', 'usual schedule')} blocks`],
            [records.requests.filter((r) => r.Teacher__c === t.Id && r.Status__c === 'New').length, 'an open time-off request', 'open time-off requests'],
            [records.meetings.filter((m) => m.Teacher__c === t.Id && upTo(m)).length, 'a meeting place', 'meeting places'],
            [records.dayChanges.filter((d) => d.Teacher__c === t.Id && d.Date__c >= today).length, 'a one-day change', 'one-day changes']
        ].filter(([n]) => n > 0).map(([n, one, many]) => (n === 1 ? one : `${n} ${many}`));
        return found.length < 2 ? found.join('') : `${found.slice(0, -1).join(', ')} and ${found.at(-1)}`;
    }

    const isActive = (t, today) => Boolean(t.Active__c) && !(t.Inactive_From__c && t.Inactive_From__c <= today);
    const typed = (change, t) => typeof change.name === 'string' && sameName(change.name, t.Name);

    /**
     * An erasure `elsewhere`: the change is at the person's own location, which whoever asks may not open, and says nothing of. The
     * name comes before `seen`: answered otherwise, any id would tell whether it is someone there, and when they last changed.
     */
    function arriveAt(t, change, seen) {
        const c = !t || t[ERASED] ? undefined : records.centers.length === 1 ? records.centers[0] : records.centers.find((x) => x.Id === t.Center__c);
        if (!c || !typed(change, t)) throw refused(NOT_YET);
        if (modified(t) > seen) throw changed(CHANGED_ELSEWHERE);
        here = c.Id;
    }

    /**
     * HIST-25 to HIST-34 (D282, D291): a person's details taken out, all or nothing. Only a Kvell overseer, only of someone
     * already inactive with nothing planned from today on, and only with their name typed. Their record, what they wrote or
     * were written, their name in other text, and every stored label and value of the history are cleaned; the history keeps
     * its entries, dates and makers, and gains one line without a name. Never undone.
     * Moved over, only a super admin, `elsewhere` too: in a department they may not open. Their name goes from the access records in the same save.
     * Someone with several jobs is erased at every one of them (DATA-82).
     */
    function erase(change, seen) {
        const elsewhere = movedOver && change.elsewhere === true;
        if (!elsewhere) arrive(change.location, NOTHING_ERASED);
        if (movedOver && asked(actor, { do: 'erase' }) !== 'yes') throw refused(`Only a super admin can erase a person's details. ${NOTHING_ERASED}`);
        if (!movedOver && !overseers.includes(actor)) throw refused(`Only a Kvell overseer can erase a person's details. ${NOTHING_ERASED}`);
        const id = change.erase;
        const t = find('Kvell_Teacher__c', id);
        if (elsewhere) arriveAt(t, change, seen);
        stay([{ id }], NOTHING_ERASED);
        if (!t) throw refused(`That person isn't here any more. ${NOTHING_ERASED}`);
        if (t[ERASED]) throw refused(`This person's details were already erased. ${NOTHING_ERASED}`);
        if (modified(t) > seen) throw changed(changedText(t, t.Name, NOTHING_ERASED));
        const { active, ahead } = stillHere(t);
        if (elsewhere && (active || ahead)) throw refused(NOT_YET);
        if (active) throw refused(`${t.Name} is still active. Make them inactive first. ${NOTHING_ERASED}`);
        if (ahead) throw refused(`${t.Name} still has ${ahead}. Take those off first. ${NOTHING_ERASED}`);
        if (!typed(change, t)) throw refused(`The name typed doesn't match. ${NOTHING_ERASED}`);
        // DATA-82: every job of theirs, this one first; what only another would say comes last of all.
        const theirs = jobsWith(id);
        const ids = theirs.map((r) => r.Job);
        const isOpen = opensAll(ids);
        const isTold = !elsewhere && isOpen;
        const at = here;
        // The jobs they saw: one taken apart since leaves no other sign. Someone who doesn't open them all is refused whatever they name.
        const saw = Array.isArray(change.jobs) ? change.jobs : [];
        const sawOthers = saw.some((job) => job !== id);
        const since = () => changed(elsewhere ? CHANGED_ELSEWHERE : CHANGED_SINCE);
        if (sawOthers && !(isOpen && saw.length === ids.length && ids.every((job) => saw.includes(job)))) throw since();
        const jobs = [t, ...(theirs.length ? othersToErase(id, theirs, elsewhere, isTold, seen) : [])];
        if (theirs.length && isOpen && !sawOthers) throw since(); // they open them all, and weren't shown them

        // What they have or had at any of them is looked for at each, so all of it is read before anything is written.
        const histories = jobs.map((job) => {
            const place = theirs.length ? locationOf('teachers', job) : at;
            return { job, place, entries: history.filter((e) => e.location === place) };
        });
        const known = knownOf(histories.map(({ job, entries }) => [job, entries]));
        const own = !theirs.length || isTold ? null : knownOf([[t, histories[0].entries]]); // all that is said of this department to someone who doesn't open the others
        const before = { history: history.slice(), rewritten: new Set(rewritten) };
        rollbackErase = () => {
            history.length = 0;
            history.push(...before.history);
            rewritten.clear();
            for (const x of before.rewritten) rewritten.add(x);
        };
        if (theirs.length) joined = allJobs().filter((r) => !theirs.includes(r)); // and with them the times kept
        keepLast();
        const lefts = histories.map(({ job, place, entries }) => {
            here = place;
            const left = eraseHere(job, known, job === t ? own : null, entries);
            const entryId = log(ERASE_LABEL, 'Teachers', 'Removed', ERASE_GROUP, [entry('Kvell_Teacher__c', job.Id, 'erase', FORMER, null, null)], null);
            return { ...left, place, entryId };
        });
        here = at;

        const said = [`${ERASE_LABEL}.`, ...saidOf(lefts, elsewhere, isTold)];
        if (movedOver) {
            access = accessWithout(namesEverywhere(lefts));
            const named = isTold ? jobs : [t]; // another job's name is told to nobody who doesn't open them all, so nor is whose it is like
            if (named.some((job) => everyone().some((p) => p.standing === 'removed' && !p.erased && p.name && sameName(p.name, job.Name)))) said.push(SAME_NAME_REMOVED);
        }
        return { ok: true, entryId: lefts[0].entryId, ids: {}, said: said.join(' ') };
    }

    /** Whether someone is still active where the change is, today there, and what is still planned for them. */
    function stillHere(t) {
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: zone() }).format(new Date(time));
        return { active: isActive(t, today), ahead: planned(t, today) };
    }

    /**
     * DATA-82: the person's other jobs, when each may be erased with this one. What keeps one from it is told only to someone who opens
     * every department of theirs (`isTold`): to anyone else it is one sentence, for one that changed since `seen` too.
     */
    function othersToErase(id, theirs, elsewhere, isTold, seen) {
        const notYet = elsewhere ? NOT_YET : NOT_YET_HERE;
        if (!jobRows()) throw refused(notYet);
        const read = new Date(seen).toISOString();
        const teacher = (r) => find('Kvell_Teacher__c', r.Job);
        if (theirs.some((r) => modified(teacher(r)) > seen || r.At > read)) throw isTold ? changed(CHANGED_SINCE) : refused(notYet); // said otherwise, trying one `seen` after another would find when
        const at = here;
        const others = theirs.filter((r) => r.Job !== id).map(teacher);
        for (const t of others) {
            here = locationOf('teachers', t);
            const { active, ahead } = stillHere(t);
            const place = nameOf('Kvell_Center__c', here);
            here = at;
            if (!active && !ahead) continue;
            if (!isTold) throw refused(notYet);
            throw refused(active ? `${t.Name} is still active at ${place}. Make them inactive there first. ${NOTHING_ERASED}` : `${t.Name} still has ${ahead} at ${place}. Take those off first. ${NOTHING_ERASED}`);
        }
        return others;
    }

    /**
     * What is said of what was left (HIST-34): at the department erased from as of anyone; at another of theirs (DATA-82) by its name to
     * someone who opens them all, else that something may be, as of what only another job told of the first (`isMore`). From
     * `elsewhere`, of the first in the words for one that may not be open.
     */
    function saidOf(lefts, elsewhere, isTold) {
        const [own, ...others] = lefts.map((l) => ({ place: l.place, said: leftSaid(l, { word, aWord }, elsewhere) }));
        const more = others.filter((l) => l.said).map((l) => (isTold ? `${nameOf('Kvell_Center__c', l.place)}: ${l.said}` : LEFT_ELSEWHERE));
        if (lefts[0].isMore) more.push(LEFT_ELSEWHERE);
        return [own.said, ...new Set(more)].filter(Boolean);
    }

    /**
     * The names looked for at every one of a person's departments, for the access records, which are the whole center's: one left at any
     * of them, since another there has it, is left there too.
     */
    function namesEverywhere([first, ...rest]) {
        const words = (name) => nameWords(name).join(' ');
        const at = (l, name) => l.names.find((n) => words(n.name) === words(name));
        return first.names.filter(({ name }) => rest.every((l) => at(l, name))).map(({ name, shields }) => ({ name, shields: [...shields, ...rest.flatMap((l) => at(l, name).shields)] }));
    }

    /**
     * One job's details taken out, everywhere at the location the change is at. Everything is worked out first; nothing is written until
     * all of it is. `own` is what this job alone held of them, when only what is left of that may be told.
     */
    function eraseHere(t, known, own, entriesHere) {
        const id = t.Id;
        const atHere = (list, r) => records.centers.length < 2 || locationOf(list, r) === here;
        const others = records.teachers.filter((o) => o.Id !== id && atHere('teachers', o));
        const places = PLACES.flatMap(([list, , kind]) => records[list].filter((r) => atHere(list, r)).map((r) => ({ kind, name: numberText(r.Name) }))).filter((p) => p.name);
        const look = lookFor(t, { others, places, entries: entriesHere, known, said: { word, aWord } });
        const ownLook = own && lookFor(t, { others, places, entries: entriesHere, known: own, said: { word, aWord } });
        // HIST-34: what is knowingly left besides what lookFor tells: a request from a sender not theirs that named them, their mobile written another way.
        const kept = { ...look.kept, unknownSender: false, otherForm: false };
        const ownKept = ownLook && { ...ownLook.kept, unknownSender: false, otherForm: false };
        const take = (text) => {
            if (typeof text !== 'string') return text;
            const out = takeOut(text, look);
            if (writtenAnotherWay(out, look.mobiles)) kept.otherForm = true;
            if (ownLook && writtenAnotherWay(out, ownLook.mobiles)) ownKept.otherForm = true;
            return out;
        };
        // A request of nobody's named them in `texts`.
        const namedByNobody = (values, texts) => {
            kept.unknownSender = true;
            if (ownLook && rewrite(values, texts, (v) => (typeof v === 'string' ? takeOut(v, ownLook) : v)) !== values) ownKept.unknownSender = true;
        };
        const none = () => null;
        // HIST-26: a record is the person's by what it names now; one removed, by what its history last gave it.
        const isTheirs = (o, r) => r.Teacher__c === id || (o === 'Kvell_Request__c' && sentByThem(r, look.addresses));
        const theirsGone = new Map();
        const ownedInHistory = (o, recordId) => {
            if (!OWNED_TEXT[o]) return false;
            const live = find(o, recordId);
            if (live) return isTheirs(o, live);
            if (!theirsGone.has(`${o} ${recordId}`)) {
                const last = lastHeld(o, recordId, entriesHere, look.addresses);
                theirsGone.set(`${o} ${recordId}`, Boolean(last) && (last.teacher === id || last.theirs));
            }
            return theirsGone.get(`${o} ${recordId}`);
        };
        // HIST-34: a request linked to nobody (now, or last in its history when removed), whose text an erasure changes but doesn't take whole.
        const linkedToNobody = (o, recordId) => {
            if (o !== 'Kvell_Request__c') return false;
            const live = find(o, recordId);
            return live ? !live.Teacher__c : !lastHeld(o, recordId, entriesHere, look.addresses)?.teacher;
        };
        const cleaned = {};
        for (const [o, list] of Object.entries(LISTS)) {
            if (o === 'Kvell_Teacher__c') continue;
            cleaned[list] = records[list].map((r) => {
                if (!atHere(list, r)) return r;
                const mine = OWNED_TEXT[o] && isTheirs(o, r);
                let next = mine ? rewrite(r, OWNED_TEXT[o], none) : r;
                if (mine && o === 'Kvell_Message__c' && unsent(next)) next = { ...next, Status__c: 'Discarded' };
                const out = rewrite(next, NAMED_IN[o] ?? [], take);
                if (out !== next && !mine && linkedToNobody(o, r.Id)) namedByNobody(next, NAMED_IN[o]);
                return out;
            });
        }
        const person = { ...t, ...Object.fromEntries(PERSON_FIELDS.map((f) => [f, null])), Name: FORMER, [ERASED]: true }; // Active and the day they left are kept: past weeks and ratios still count them (HIST-26)
        const entries = history.map((e) => {
            if (e.location !== here) return e;
            const records2 = e.records.map((r) => {
                // HIST-27: by field name: the person's own record and their records' own text; then the listed text of every other record.
                const self = r.o === 'Kvell_Teacher__c' && r.id === id;
                const owned = !self && ownedInHistory(r.o, r.id);
                const wipe = self ? PERSON_FIELDS : owned ? OWNED_TEXT[r.o] : [];
                const texts = NAMED_IN[r.o] ?? [];
                const values = (v) => {
                    const wiped = rewrite(v, wipe, none);
                    const out = rewrite(wiped, texts, take);
                    if (out !== wiped && !owned && linkedToNobody(r.o, r.id)) namedByNobody(wiped, texts);
                    return out;
                };
                return { ...r, name: self ? FORMER : take(r.name), before: values(r.before), after: values(r.after) };
            });
            const next = { ...e, label: take(e.label), from: take(e.from), records: records2 };
            return JSON.stringify(next) === JSON.stringify(e) ? e : next;
        });

        // Written all at once from here.
        const was = new Set(Object.keys(cleaned).flatMap((l) => records[l]));
        for (const [l, v] of Object.entries(cleaned)) {
            records[l] = v;
            for (const r of v) if (!was.has(r)) stamp(r);
        }
        records.teachers = records.teachers.map((x) => (x.Id === id ? person : x));
        stamp(person);
        entries.forEach((e, i) => {
            if (e === history[i]) return;
            history[i] = e;
            rewritten.add(e.id);
        });
        const said = ownLook ? { stillIn: ownLook.stillIn, kept: ownKept } : { stillIn: look.stillIn, kept };
        const isMore = said.stillIn.length < look.stillIn.length || KEPT.some(([key]) => kept[key] && !said.kept[key]); // left, but only another job tells it
        return { names: look.names, left: look.left, ...said, isMore };
    }

    function undo(doneId, location) {
        arrive(location, 'Nothing was undone.');
        const done = history.find((e) => e.id === doneId);
        if (!done) throw refused('That change isn\'t in the history any more, so it can\'t be undone.');
        if (done.location !== here) throw refused(`That belongs to another ${word('location', 'location')}. Nothing was undone.`);
        if (done.byId !== actor) throw refused('Only the admin who made a change can undo it.');
        if (done.action === 'Sent') throw refused(`Sent ${word('messages', 'messages')} can't be taken back.`);
        if (done.undoes) throw refused('An undo can\'t be undone.');
        if (done.group?.startsWith('file:')) throw refused('Opening a Kvell file can\'t be undone.');
        if (history.some((e) => e.undoes === done.id)) throw refused('That change was already undone.');
        if (done.group === ERASE_GROUP) throw refused(NOT_UNDONE_ERASING); // HIST-28
        if (movedOver && done.group === MOVE_GROUP) throw refused(NOT_UNDONE_MOVING);
        {
            const gone = erasedIds();
            if (gone.size && done.records.some((r) => [...idsNamed(r)].some((v) => gone.has(v)) || records[LISTS[r.o] ?? 'teachers'].some((x) => x.Id === r.id && ofErased(x, gone)))) throw refused(NOT_UNDONE_ERASED);
        }
        if (done.records.some((r) => r.o === 'Kvell_Center__c' && r.op === 'create')) throw refused(`Adding a ${word('location', 'location')} can't be undone. An empty one can be removed in Setup.`);
        const added = (o) => done.records.some((r) => r.o === o && r.op === 'create');
        if (added('Kvell_Teacher__c') && added('Kvell_Room__c')) throw refused(addedBothSaid(word)); // HIST-8 (D288)
        if (added('Kvell_Teacher__c')) throw refused(addedTeacherSaid(aWord));
        if (added('Kvell_Room__c')) throw refused(addedRoomSaid(aWord));
        if (done.records.some((r) => r.op === 'whoOpens')) throw refused(movedOver ? `${IN_PEOPLE} Nothing was undone.` : 'That can\'t be undone here. You can change it in Setup.');
        stay(done.records, 'Nothing was undone.');
        const since = Date.parse(done.at);
        const remade = {};
        const touched = [];
        const remapped = (v) => (typeof v === 'string' && v in remade ? remade[v] : v);
        for (const r of [...done.records].reverse()) {
            if (!LISTS[r.o]) throw refused('That change can\'t be undone.');
            if (r.op === 'create' || r.op === 'update') {
                const current = held(r.o, r.id, r.name, 'Nothing was undone.');
                if (r.op === 'update' && r.o === 'Kvell_Teacher__c' && Object.hasOwn(r.before ?? {}, NUMBER)) numberStays(r.before[NUMBER], r.id, current[NUMBER], 'Nothing was undone.');
                if (modified(current) > since) throw changed(changedText(current, r.name, 'Nothing was undone.'));
                if (r.op === 'create') {
                    remove(r.o, r.id);
                    touched.push(entry(r.o, r.id, 'delete', r.name, r.after ?? {}, null));
                } else {
                    const now = {};
                    const back = {};
                    for (const field of Object.keys(r.before ?? {})) {
                        notWhoOpens(r.o, field, 'Nothing was undone.');
                        now[field] = current[field] ?? null;
                        back[field] = remapped(r.before[field]);
                        if (r.o === 'Kvell_Teacher__c' && field === NUMBER) back[field] = numberSet(back[field], r.id, current[field]);
                    }
                    write(r.o, r.id, back);
                    touched.push(entry(r.o, r.id, 'update', r.name, now, r.before));
                }
            } else if (r.op === 'delete') {
                const fields = {};
                for (const [field, value] of Object.entries(r.before ?? {})) fields[field] = remapped(value);
                if (r.o === 'Kvell_Special_Day_Room__c') fields.Unique_Key__c = `${fields.Special_Day__c}:${fields.Room__c}`;
                if (r.o === 'Kvell_Room_Age_Group__c') fields.Unique_Key__c = `${fields.Room__c}:${fields.Age_Group__c}`;
                if (r.o === 'Kvell_Cover__c') standInBackOnUndo(fields);
                const made = insert(r.o, fields);
                remade[r.id] = made.Id;
                touched.push(entry(r.o, made.Id, 'create', r.name, null, fields));
            }
        }
        const stays = done.records.some(staysAtOthers) ? ONLY_HERE : ''; // DATA-81: said to whoever undid it, and in no history
        const entryId = log(`Undid: ${lowerFirst(done.label)}`, done.area, 'Undone', done.group, touched, done.id);
        return { ok: true, entryId, said: `Undone: ${lowerFirst(done.label)}.${stays}`, touched };
    }

    function log(label, area, action, group, touched, undoes, from) {
        const id = `e${++n}`;
        markTaken(touched);
        history.push({ id, location: here, label: label || 'A change', area: area || 'Setup', action: action || 'Changed', group: group ?? null, records: clone(touched), byId: actor, by: users[actor] ?? null, at: now(), undoes, from: from ?? null });
        return id;
    }

    // ---------- one person with several jobs (docs/engineering/access-one-person.md) ----------

    /** The rows that say who has several jobs; null when they can't be read, all of them or none. */
    function jobRows() {
        if (joined === undefined) return [];
        if (!movedOver || !Array.isArray(joined)) return null;
        const at = new Map(records.teachers.map((t) => [t.Id, locationOf('teachers', t)]));
        const jobs = new Set();
        const places = new Map(); // person -> the locations they have a job at
        for (const r of joined) {
            if (!isRecord(r) || !JOB_FIELDS.every((f) => isId(r[f])) || jobs.has(r.Job) || !isId(at.get(r.Job))) return null;
            jobs.add(r.Job);
            const theirs = places.get(r.Person) ?? new Set();
            if (theirs.has(at.get(r.Job))) return null; // one job for each department
            places.set(r.Person, theirs.add(at.get(r.Job)));
        }
        return [...places.values()].every((p) => p.size > 1) ? joined : null;
    }
    /** The rows that name a job, where the rest can't be read too: what a job is kept from doesn't end because another row is torn. */
    const allJobs = () => (movedOver && Array.isArray(joined) ? joined.filter((r) => isRecord(r) && isId(r.Job)) : []);
    /** Every row of whoever has this job; none when it is their only one. */
    function jobsWith(id) {
        const rows = allJobs();
        const own = rows.find((r) => r.Job === id);
        if (!own) return [];
        return isId(own.Person) ? rows.filter((r) => r.Person === own.Person) : [own];
    }
    /** These teachers, each person once: by a job whoever asks can open, so nothing says there is another, or else the first. */
    function eachOnce(teachers) {
        const people = new Set();
        const opened = teachers.filter((t) => opensHolderOf('teachers', t));
        return [...opened, ...teachers.filter((t) => !opened.includes(t))].filter((t) => {
            const person = jobsWith(t.Id)[0]?.Person;
            if (!isId(person)) return true;
            const isFirst = !people.has(person);
            people.add(person);
            return isFirst;
        });
    }
    /** Whether whoever asks opens the department of every one of these jobs today. */
    function opensAll(jobs) {
        const opened = new Set(open().map((c) => c.Id));
        return jobs.every((id) => opened.has(locationOf('teachers', find('Kvell_Teacher__c', id))));
    }
    /**
     * Refused unless whoever asks opens every one of these jobs' departments, these are the jobs they saw (`told`: one taken apart since
     * leaves no other sign on a job whose number stayed), and none of it changed since they read it.
     */
    function mayChangeJobs(jobs, told, seen) {
        const read = new Date(seen).toISOString();
        if (!Array.isArray(told) || told.length !== jobs.length || !jobs.every((id) => told.includes(id))) throw refused('');
        if (!opensAll(jobs) || jobs.some((id) => modified(find('Kvell_Teacher__c', id)) > seen) || allJobs().some((r) => jobs.includes(r.Job) && r.At > read)) throw refused('');
    }
    /** Whether whoever asks may change this person at every job of theirs: they open every one, or it is their only one. */
    function changesEveryJob(id) {
        const theirs = jobsWith(id).map((r) => r.Job);
        return !theirs.length || (jobRows() !== null && opensAll(theirs));
    }
    /**
     * DATA-81: a name, email, mobile or ID number just changed at one job, given to the person's others, with a line in each one's own
     * history that says only that. By someone who opens every one; from anyone else it stays where it was made.
     */
    function detailsToEveryJob(touched, seen) {
        const at = here;
        for (const e of touched) {
            const details = changedDetails(e);
            if (!details.length || !changesEveryJob(e.id)) continue;
            for (const { Job } of jobsWith(e.id)) {
                const t = find('Kvell_Teacher__c', Job);
                const other = details.filter((f) => numberText(t[f]) !== numberText(e.after[f]));
                if (!other.length) continue;
                if (modified(t) > seen) throw changed(changedText(t, t.Name));
                const [had, given] = [t, e.after].map((of) => Object.fromEntries(other.map((f) => [f, of[f] ?? null])));
                here = locationOf('teachers', t);
                write('Kvell_Teacher__c', Job, given);
                const words = listed(other.map((f) => DETAILS[f]));
                log(`${words.charAt(0).toUpperCase()}${words.slice(1)} changed`, 'Teachers', 'Changed', null, [entry('Kvell_Teacher__c', Job, 'update', t.Name, had, given)], null);
                here = at;
            }
        }
    }
    /** Whether an Undo of this entry leaves what it changed at another of the person's jobs, for someone who may know there is one (DATA-81). */
    function staysAtOthers(e) {
        const details = changedDetails(e);
        if (!details.length || !changesEveryJob(e.id)) return false;
        const others = jobsWith(e.id).filter((r) => r.Job !== e.id).map((r) => find('Kvell_Teacher__c', r.Job));
        return others.some((t) => details.some((f) => numberText(t[f]) === numberText(e.after[f])));
    }
    /** `number` for each of these jobs that has another, with a line in the history of its own department that says only that. */
    function giveNumber(jobs, number) {
        for (const id of jobs) {
            const t = find('Kvell_Teacher__c', id);
            if (numberText(t[NUMBER]) === number) continue;
            here = locationOf('teachers', t);
            write('Kvell_Teacher__c', id, { [NUMBER]: number });
            log(NUMBER_CHANGED, 'Teachers', 'Changed', null, [entry('Kvell_Teacher__c', id, 'update', t.Name, { [NUMBER]: t[NUMBER] }, { [NUMBER]: number })], null);
        }
    }
    const isFree = (number, among) => !records.teachers.some((t) => !among.includes(t.Id) && sameNumber(t[NUMBER], number));

    /** Two teachers, and everyone either is joined with already, are one person from now on. */
    function join({ one, other, keep, jobs: told }, seen) {
        const rows = jobRows();
        const cards = [one, other].map((id) => find('Kvell_Teacher__c', id));
        if (!rows || cards.some((t) => !t || t[ERASED]) || (keep !== one && keep !== other)) throw refused('');
        const jobs = [one, other].flatMap((id) => (jobsWith(id).length ? jobsWith(id).map((r) => r.Job) : [id]));
        const places = new Set(jobs.map((id) => locationOf('teachers', find('Kvell_Teacher__c', id))));
        if (places.size !== jobs.length) throw refused(''); // two in one department, or joined already
        mayChangeJobs(jobs, told, seen);
        const number = numberText(find('Kvell_Teacher__c', keep)[NUMBER]);
        if (cards.some((t) => !numberText(t[NUMBER])) || !isFree(number, jobs)) throw refused('');
        const Person = (jobsWith(one)[0] ?? jobsWith(other)[0])?.Person ?? takeId();
        const stay = rows.filter((r) => r.Person === Person || !jobs.includes(r.Job));
        const come = jobs.filter((id) => !stay.some((r) => r.Job === id));
        const row = (Job) => {
            const was = rows.find((r) => r.Job === Job);
            const made = { Person, Job, By: actor, At: now(), Number: was?.Number ?? numberText(find('Kvell_Teacher__c', Job)[NUMBER]) };
            return was ? { ...made, Before: [...whoseBefore(was), { Person: was.Person, At: was.At }] } : made;
        };
        joined = [...stay, ...come.map(row)];
        giveNumber(jobs, number);
    }

    /** One job is someone else's than the others from now on. Whichever side's number was changed gets one it had, or the next. */
    function takeApart({ job, jobs: told }, seen) {
        const theirs = jobsWith(job);
        if (!jobRows() || !theirs.length) throw refused('');
        const jobs = theirs.map((r) => r.Job);
        mayChangeJobs(jobs, told, seen);
        const others = theirs.filter((r) => r.Job !== job);
        const own = theirs.find((r) => r.Job === job);
        const changing = sameNumber(own.Number, find('Kvell_Teacher__c', job)[NUMBER]) ? others : [own];
        const ids = changing.map((r) => r.Job);
        madeLast = 0;
        const number = changing.map((r) => r.Number).find((n) => isFree(n, ids)) ?? nextNumber();
        keepLast();
        const alike = stillAlike(own, others);
        joined = joined.filter((r) => r.Job !== job && (others.length > 1 || r.Person !== own.Person));
        tellOthers(new Map([[own.Person, daysOf(own.Person, joinedDay(own))]]), null); // those still joined, of what this job told them
        giveNumber(ids, number);
        return alike.length ? stayAlike(alike.map((f) => DETAILS[f])) : null;
    }
    /**
     * DATA-81: which of a name, email and mobile are the same at both sides now, and at one of them not what they were when the two were
     * joined. Kvell can't know whose it is, so it stays, and whoever takes them apart is told.
     */
    function stillAlike(own, others) {
        const alike = new Set();
        for (const other of others) {
            const from = firstJoined(own, other);
            const cards = [own, other].map((r) => find('Kvell_Teacher__c', r.Job));
            const then = [own, other].map((r) => whenJoined(r.Job, from));
            for (const f of Object.keys(DETAILS)) {
                const [one, two] = cards.map((t) => numberText(t[f]));
                if (one === two && then.some((had) => f in had && had[f] !== one)) alike.add(f);
            }
        }
        return Object.keys(DETAILS).filter((f) => f !== NUMBER && alike.has(f));
    }
    /** Whose this job was before the others it was joined with became someone else's too, and since when: `[{ Person, At }]`, oldest first. */
    const whoseBefore = (r) => (Array.isArray(r.Before) ? r.Before : []).filter((x) => isRecord(x) && isId(x.Person) && isId(x.At));
    /** When these two jobs of one person were joined with each other, whoever else came to be joined with both since. */
    function firstJoined(one, other) {
        const others = [...whoseBefore(other), other];
        for (const x of [...whoseBefore(one), one]) {
            const same = others.find((y) => y.Person === x.Person);
            if (same) return same.At > x.At ? same.At : x.At;
        }
        return one.At; // never: they are one person's now
    }
    /** What each detail of a job changed after `from` was before the first of those changes, as its department's history has it. */
    function whenJoined(job, from) {
        const place = placeOf(job);
        const had = {};
        for (const x of history.filter((e) => e.at > from && e.location === place).flatMap((e) => e.records.filter((r) => r.id === job))) {
            for (const f of changedDetails(x)) had[f] ??= numberText(x.before?.[f]);
        }
        return had;
    }

    // ---------- when a job takes someone, and what their other departments are told (docs/engineering/access-taken.md) ----------

    const placeOf = (job) => locationOf('teachers', find('Kvell_Teacher__c', job));
    /** The time zone of a location, when this computer knows it. */
    function zoneAt(place) {
        const zone = find('Kvell_Center__c', place)?.Time_Zone__c;
        return isZone(zone) ? zone : null;
    }
    /** The day a job was joined, where it is; null when its row doesn't say. */
    function joinedDay(r) {
        const at = momentOf(r.At);
        return at === null ? null : dayIn(zoneAt(placeOf(r.Job)) ?? 'UTC', at);
    }
    const dayAt = (place) => dayIn(zoneAt(place) ?? 'UTC', time);
    /** The day from which a job's times are to be worked out, again or at all; null when what is kept stands. */
    function redoFrom(r) {
        const joinedOn = joinedDay(r);
        const kept = joinedOn === null ? null : readKept(r.Taken);
        if (!kept) return joinedOn;
        const marked = r.Redo === undefined ? [] : [isDay(r.Redo) ? r.Redo : joinedOn];
        const older = kept.version === TAKEN_VERSION ? [] : [dayAt(placeOf(r.Job))];
        const days = [...marked, ...older];
        if (!days.length) return null;
        const first = earliest(days);
        return first < joinedOn ? joinedOn : first;
    }
    /** The teachers whose own plan a record of one person is, before the change and after it. */
    const teachersOf = (e) => [e.before?.Teacher__c, e.after?.Teacher__c, find(e.o, e.id)?.Teacher__c].filter(isId);

    /**
     * In the same save as a change: which jobs here are to be worked out again and from which day (when in doubt, everyone joined
     * here), and which people's other departments are told something else now.
     */
    function markTaken(touched) {
        const rows = jobRows() ?? [];
        const own = rows.filter((r) => placeOf(r.Job) === here);
        if (!own.length) return;
        const today = dayAt(here);
        const redo = new Map(); // a job, and the earliest day a change to it touches
        const mayDiffer = new Map(); // people, by their keys, and the days what is told of them may differ on
        for (const e of touched) {
            if (MOVES_NOBODY.includes(e.o)) continue;
            const isAbsence = e.o === 'Kvell_Absence__c';
            const whose = e.o === 'Kvell_Teacher__c' ? [e.id] : isAbsence || PLANS.includes(e.o) ? teachersOf(e) : [];
            const theirs = own.filter((r) => !whose.length || whose.includes(r.Job));
            const day = find(e.o, e.id)?.Date__c;
            for (const r of theirs) {
                const days = isAbsence ? around([...datesIn(e.before), ...datesIn(e.after), day])
                    : e.o === 'Kvell_Teacher__c' && ['Active__c', 'Inactive_From__c', 'First_Day__c'].some((f) => alters(e, f)) ? around(records.absences.filter((a) => a.Teacher__c === r.Job).map((a) => a.Date__c))
                        : e.o === 'Kvell_Center__c' && alters(e, 'Time_Zone__c') ? daysOf(r.Person, joinedDay(r)) : [];
                if (days.length) mayDiffer.set(r.Person, [...(mayDiffer.get(r.Person) ?? []), ...days]);
            }
            const isDetailsAlone = e.o === 'Kvell_Teacher__c' && [e.before, e.after].filter(isRecord).flatMap(Object.keys).every((f) => Object.hasOwn(DETAILS, f));
            if (isAbsence || isDetailsAlone) continue;
            const also = !OF_ONE_DAY.includes(e.o) ? [today] : isDay(day) ? [day] : [];
            const dates = [...datesIn(e.before), ...datesIn(e.after), ...also];
            const first = dates.length ? earliest(dates) : today;
            for (const r of theirs) redo.set(r.Job, earliest([first, redo.get(r.Job) ?? first]));
        }
        joined = joined.map((r) => {
            const first = redo.get(r.Job);
            if (!own.includes(r) || first === undefined || r.Taken === undefined || (r.Redo !== undefined && !isDay(r.Redo))) return r;
            return { ...r, Redo: earliest([first, r.Redo ?? first]) };
        });
        tellOthers(mayDiffer, here);
    }

    /** What `work` answers over the records and rows as they were before the change under way. */
    function before(work) {
        const kept = { joined, lists: Object.fromEntries(Object.keys(was.lists).map((k) => [k, records[k]])) };
        ({ joined } = was);
        Object.assign(records, was.lists);
        try {
            return work();
        } finally {
            ({ joined } = kept);
            Object.assign(records, kept.lists);
        }
    }
    /** These dates, each with the days another time zone may move it to. */
    const around = (dates) => dates.filter(isDay).map((date) => [plusDays(date, -2), plusDays(date, 2)]);
    /**
     * Every day from one on that what is told of someone may differ on, `[first, last]` a few weeks at a time: the days named, and
     * from each day their weeks begin, until weeks of any two cycles have met and the clocks have changed both ways. After that they repeat.
     */
    function daysOf(person, from) {
        if (from === null) return [];
        const theirs = [jobRows(), before(jobRows)].flatMap((rows) => rows ?? []).filter((r) => r.Person === person);
        const kept = theirs.flatMap((r) => readKept(r.Taken) ?? []);
        const isTheirs = (a) => theirs.some((r) => r.Job === a.Teacher__c);
        const begin = new Set([from, ...kept.flatMap((k) => k.stretches.map((s) => s.from)).filter((d) => d > from)]);
        const named = new Set([...kept.flatMap((k) => k.days.map((d) => d.date)), ...records.absences.filter(isTheirs).map((a) => a.Date__c)].filter((d) => d >= from));
        return [...[...begin].flatMap((d) => Array.from({ length: 15 }, (_, i) => [plusDays(d, 28 * i - 2), plusDays(d, 28 * i + 25)])), ...around([...named])];
    }
    /** The days of these ranges, each day once: in order, those that meet as one. */
    function eachDayOnce(ranges) {
        const out = [];
        for (const [from, to] of ranges.filter((r) => r.every(isDay)).sort(([a], [b]) => byText(a, b))) {
            const last = out.at(-1);
            if (!last || from > plusDays(last[1], 1)) out.push([from, to]);
            else if (to > last[1]) last[1] = to;
        }
        return out;
    }
    /**
     * The other departments of these people told now, each only where what it is told isn't what it was before the change under
     * way (DATA-79). The department of the change is told too where its own time zone moved, since its list moved with its clock.
     */
    function tellOthers(mayDiffer, place) {
        if (!mayDiffer.size) return;
        const [had, rows] = [before(jobRows) ?? [], jobRows() ?? []];
        const isTheirs = (r) => mayDiffer.has(r.Person);
        const [busy, wasBusy] = [busyOf(rows, isTheirs), before(() => busyOf(had, isTheirs))];
        const differs = (r) => eachDayOnce(mayDiffer.get(r.Person)).some(([from, to]) =>
            JSON.stringify(notHereAt(rows, busy, r, from, to)) !== JSON.stringify(before(() => notHereAt(had, wasBusy, r, from, to))));
        const isAsked = (r) => placeOf(r.Job) !== place || zoneAt(place) !== before(() => zoneAt(place));
        joined = joined.map((r) => (isTheirs(r) && isAsked(r) && differs(r) ? { ...r, Told: now() } : r));
    }

    /** When what this job's department is told of its person last changed (ms). */
    const toldAt = (rows, own) => Math.max(...rows.filter((r) => r.Person === own.Person).map((r) => momentOf(r.At) ?? 0), momentOf(own.Told) ?? 0);
    /** When what this location is told last changed, if it did since; else null. */
    function toldSince(place, since) {
        const rows = jobRows() ?? [];
        const own = rows.filter((r) => placeOf(r.Job) === place);
        const at = new Date(Math.max(0, ...own.map((r) => toldAt(rows, r)))).toISOString();
        return at > since ? at : null;
    }
    /** Refused when a change plans someone whose times elsewhere changed since it was worked out, in the same words whatever changed. */
    function notToldSince(touched, seen) {
        const rows = jobRows() ?? [];
        if (!rows.length) return;
        for (const e of touched) {
            if (!PLANS.includes(e.o) || e.op === 'delete') continue;
            for (const id of teachersOf(e)) {
                const own = rows.find((r) => r.Job === id);
                if (own && toldAt(rows, own) > seen) throw changed(`The times ${nameOf('Kvell_Teacher__c', id)} can be here changed since you opened it. Nothing was saved.`);
            }
        }
    }

    /** What each job of these people says of when they are taken, by its teacher, the absences gone through once. */
    function busyOf(rows, isAsked) {
        const out = new Map(rows.filter(isAsked).map((r) => [r.Job, { teacher: find('Kvell_Teacher__c', r.Job), kept: readKept(r.Taken), away: [] }]));
        for (const a of records.absences) {
            const said = out.get(a.Teacher__c);
            const date = a.Date__c;
            if (said && isDay(date) && activeOn(said.teacher, date)) said.away.push({ date, start: minutesAt(a.Start_Time__c), end: minutesAt(a.End_Time__c) });
        }
        return out;
    }

    /** When someone can't be at this job, for work or time out at their others, as one list, in this location's own time. */
    function notHereAt(rows, busy, own, from, to) {
        const zone = zoneAt(placeOf(own.Job));
        const all = [];
        for (const other of rows.filter((r) => r.Person === own.Person && r.Job !== own.Job)) {
            const at = [momentOf(own.At), momentOf(other.At)];
            if (at.includes(null)) continue;
            const joinedOn = dayIn(zone ?? 'UTC', Math.max(...at));
            const first = from < joinedOn ? joinedOn : from;
            if (first > to) continue;
            const there = zoneAt(placeOf(other.Job));
            const isApart = zone !== null && there !== null && zone !== there;
            const [begin, end] = isApart ? [plusDays(first, -2), plusDays(to, 2)] : [first, to];
            const { kept, away } = busy.get(other.Job);
            const times = kept ? opened(kept, begin, end) : [];
            const whole = [];
            for (const { date, start: s, end: e } of away) {
                if (s === null && e === null) whole.push({ date, start: 0, end: WHOLE_DAY }); // a whole day is the whole day
                else if ((s ?? 0) < (e ?? WHOLE_DAY) && date >= begin && date <= end) times.push({ date, start: s, end: e });
            }
            const here = times.flatMap((t) => (isApart ? inZone(t, there, zone) : { ...t, start: t.start ?? 0, end: t.end ?? WHOLE_DAY }));
            all.push(...[...whole, ...here].filter((t) => t.date >= first && t.date <= to));
        }
        return merged(all);
    }

    /**
     * What a load adds for this location's own people with several jobs, each only when there is any: when they can't be here
     * (`notHere`), whose times may have changed, for someone who opens all their departments (`mayHaveChanged`), and what working
     * out their times here again needs (`redo`).
     */
    function severalJobsAt(place, from, to, firstDay) {
        const rows = jobRows() ?? [];
        if (!rows.length || !isDay(from) || !isDay(to)) return {};
        const [notHere, mayHaveChanged, jobs] = [[], [], []];
        const atPlace = rows.filter((r) => placeOf(r.Job) === place);
        const busy = busyOf(rows, (r) => atPlace.some((own) => own.Person === r.Person));
        for (const own of atPlace) {
            const days = notHereAt(rows, busy, own, from, to);
            if (isDay(firstDay)) days.push(...notHereAt(rows, busy, own, firstDay, plusDays(firstDay, FIRST_DAY_COVERS)).filter((d) => d.date < from || d.date > to));
            notHere.push(...days.map((d) => ({ teacherId: own.Job, ...d })));
            const theirs = rows.filter((r) => r.Person === own.Person);
            if (theirs.some((r) => r.Job !== own.Job && redoFrom(r) !== null) && opensAll(theirs.map((r) => r.Job))) mayHaveChanged.push(own.Job);
            const redo = redoFrom(own);
            if (redo !== null) jobs.push({ teacherId: own.Job, from: redo });
        }
        const asked = (list) => clone(records[list].filter((r) => jobs.some((j) => j.teacherId === r.Teacher__c && r.Date__c >= j.from)));
        return {
            ...(notHere.length ? { notHere } : {}),
            ...(mayHaveChanged.length ? { mayHaveChanged } : {}),
            ...(jobs.length ? { redo: { jobs, covers: asked('covers'), dayChanges: asked('dayChanges') } } : {})
        };
    }

    /**
     * { taken, seen, location }: the times of jobs marked here, worked out by a browser from a load read at `seen`, kept from the day
     * each was asked from; refused, all of them, when anything here changed since. It leaves no history: nobody did anything.
     */
    function keepTaken({ taken, location }, seen) {
        arrive(location, 'Nothing was saved.');
        if (history.findLast((e) => e.location === here)?.at > new Date(seen).toISOString()) throw refused(NOT_KEPT);
        const rows = jobRows() ?? [];
        const made = new Map(); // a row, and what is made of it
        for (const t of Array.isArray(taken) ? taken : []) {
            const row = isRecord(t) ? rows.find((r) => r.Job === t.teacherId && placeOf(r.Job) === here) : undefined;
            const kept = row && !made.has(row) ? readKept(t) : null;
            if (!kept || kept.version !== TAKEN_VERSION || redoFrom(row) !== kept.stretches[0].from) throw refused(NOT_KEPT);
            made.set(row, kept);
        }
        if (!made.size) throw refused(NOT_KEPT);
        const news = new Map(); // people, and the first day what is kept of them differs on
        joined = joined.map((r) => {
            if (!made.has(r)) return r;
            const had = readKept(r.Taken);
            const kept = putOn(had, made.get(r));
            const [{ from }] = made.get(r).stretches;
            if (!saysTheSame(had, kept)) news.set(r.Person, had && kept.stretches[0].from === from ? earliest([had.stretches[0].from, from]) : from);
            const { Redo, ...rest } = r; // eslint-disable-line no-unused-vars
            return { ...rest, Taken: kept };
        });
        tellOthers(new Map([...news].map(([person, from]) => [person, daysOf(person, from)])), here);
        return { ok: true };
    }

    /** Runs `work` all or nothing: any refusal puts every list back as it was, and who may open each location. */
    function atomically(work) {
        const lists = Object.fromEntries(Object.values(LISTS).map((k) => [k, records[k]]));
        const copies = Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, [...v]]));
        const stamps = new Map(touchedAt);
        const people = new Set(chosen); // who is chosen to open each location (ACCESS-43), put back too
        const gone = new Map(removed); // what was removed (HIST-21), put back too
        const entries = history.length;
        const last = idLast; // the center's last ID number, put back too
        const accessBefore = access;
        const joinedBefore = joined;
        for (const [k, v] of Object.entries(copies)) records[k] = v;
        rollbackErase = null;
        was = { lists, joined };
        try {
            return work();
        } catch (e) {
            idLast = last;
            access = accessBefore;
            movedOver = access !== undefined;
            joined = joinedBefore;
            for (const [k, v] of Object.entries(lists)) records[k] = v;
            touchedAt.clear();
            for (const [k, v] of stamps) touchedAt.set(k, v);
            chosen.clear();
            for (const p of people) chosen.add(p);
            removed.clear();
            for (const [k, v] of gone) removed.set(k, v);
            history.length = entries;
            if (rollbackErase) rollbackErase();
            if (e instanceof Answer) return { ok: false, kind: e.kind, message: e.message };
            throw e;
        } finally {
            was = null;
        }
    }

    return {
        records,
        history,
        /** Salesforce's time now, as changesSince({ since: null }) gives it. */
        now,
        /** What the door keeps besides `records` and `history`, for a door kept somewhere: give it back as `saved`. */
        state() {
            return { time, n, touched: [...touchedAt], chosen: [...chosen], removed: [...removed], idLast, ...(movedOver ? { access } : {}), ...(joined === undefined ? {} : { joined }) };
        },
        /** HIST-27: the history entries an erasure rewrote and the keeper hasn't kept yet, whole; `keptRewritten()` says they are. */
        rewrittenEntries: () => history.filter((e) => rewritten.has(e.id)),
        keptRewritten: () => rewritten.clear(),
        /** Moves the clock on (ms), as time passes between a read and a change. */
        wait(ms) {
            time += ms;
        },
        /**
         * HIST-3, as KvellController.loadCenter answers: Salesforce's time first, then the records
         * (absences, covers, marked-fine rooms and day changes only in the dates asked for, when given, and covers in the month from
         * `firstDay`, a new school year's first day, DATA-43), of one
         * location: the one asked for, else the first by name (DATA-39).
         */
        load(from, to, location, firstDay = null, { by = me } = {}) {
            return as(by, () => {
                tick(0);
                const at = now();
                const locations = byName().map((c) => ({ id: c.Id, name: c.Name, limited: Boolean(c.Only_People_Chosen__c), removable: false }));
                const mine = (locations.find((l) => l.id === location) ?? locations[0])?.id ?? null;
                for (const l of locations) l.removable = l.id === mine && locations.length > 1 && untouchedFromFile(mine);
                const out = clone(records);
                if (movedOver && !mine) for (const key of Object.keys(out)) out[key] = [];
                if (records.centers.length > 1) for (const key of Object.keys(out)) out[key] = out[key].filter((r) => locationOf(key, r) === mine);
                // DATA-43 (D153): covers in range, and with a new school year's first day the month from it too, as KvellController reads them.
                const inMonth = (d) => Boolean(firstDay) && d >= firstDay && d <= plusDays(firstDay, FIRST_DAY_COVERS);
                if (from && to) for (const key of DATED) out[key] = out[key].filter((r) => (r.Date__c >= from && r.Date__c <= to) || (key === 'covers' && inMonth(r.Date__c)));
                return { now: at, me: by, location: mine, locations, canErase: movedOver ? asked(by, { do: 'erase' }) === 'yes' : overseers.includes(by), noneToOpen: shutOut(), records: out, ...(movedOver ? { peopleAndAccess: peopleAndAccess(by), ...(locations.length === 1 && records.centers.length > 1 ? { severalDepartments: true } : {}) } : {}), ...severalJobsAt(mine, from, to, firstDay) };
            });
        },
        /** The Kvell file's side of Salesforce (kvellFile), as KvellFile and changesSince answer. */
        file: {
            part: async (location, list, after, { by = me } = {}) => asToday(by, () => {
                if (!open().some((c) => c.Id === location)) throw new Error(GONE());
                if (list === 'idLast') return { records: [{ Last__c: idLast }], more: false }; // FILE-21: the center's last, kept apart from the locations
                if (list !== 'changes') return { records: clone(records[list].filter((r) => records.centers.length < 2 || locationOf(list, r) === location)), more: false };
                const entries = history.filter((e) => e.location === location);
                return { records: entries.map((e) => ({ Id: e.id, Label__c: e.label, Area__c: e.area, Action__c: e.action, From_File__c: e.from, CreatedDate: e.at, CreatedBy: { Name: e.by } })), more: false };
            }),
            // Moved over, asking for entries says who asks; the time alone is anyone's.
            look: async (location, since, { by = me } = {}) => {
                tick(0);
                const isOpen = since && (!movedOver || as(by, () => open().some((c) => c.Id === location)));
                const told = isOpen ? toldSince(location, since) : null; // when someone here can't be was changed elsewhere since, and nothing more of it
                return { now: now(), entries: isOpen ? history.filter((e) => e.location === location && e.at > since) : [], ...(told ? { told } : {}) };
            },
            soFar: async (group, { by = me } = {}) => asToday(by, () => {
                const entries = history.filter((e) => e.group === group && e.byId === by && records.centers.some((c) => c.Id === e.location));
                const location = entries.at(-1)?.location;
                if (!location || !onlyFrom(location, group)) return null;
                if (movedOver && !open().some((c) => c.Id === location)) return null;
                return { location, refs: Object.fromEntries(entries.flatMap((e) => e.records).filter((r) => r.from).map((r) => [r.from, r.id])) };
            })
        },
        /** SETUP-100, as KvellAccess.whoCanOpen answers; throws as it does. */
        whoCanOpen(location, { by = me } = {}) {
            return asToday(by, () => {
                if (movedOver) throw new Error(IN_PEOPLE);
                const c = open().find((x) => x.Id === location);
                if (!c) throw new Error(GONE());
                const canChange = overseers.includes(by);
                const how = (id) => (left.includes(id) ? (chosen.has(`${c.Id} ${id}`) ? 'gone' : null) : overseers.includes(id) ? 'overseer' : c.OwnerId === id ? 'owner' : chosen.has(`${c.Id} ${id}`) ? 'chosen' : null);
                const people = Object.entries(users).map(([id, name]) => ({ id, name, opens: !left.includes(id) && opens(id, c), how: how(id) })).filter((p) => (canChange ? p.how || !left.includes(p.id) : p.opens));
                return { location, everyone: !c.Only_People_Chosen__c, canChange, more: false, people: people.sort((a, b) => a.name.localeCompare(b.name)) };
            });
        },
        /** What someone may see of who has access: everything for a super admin, what they may ask for otherwise. */
        accessPage({ by = me } = {}) {
            return asToday(by, () => {
                const no = (message) => ({ ok: false, kind: 'refused', message });
                if (!movedOver) return no(NOT_SET_UP);
                if (!counts(by)) return no(NO_ACCESS);
                const day = today();
                const all = Object.fromEntries(['parts', 'users', 'positions', 'letIns', 'requests', 'record'].map((list) => [list, listIn(access[list])]));
                const parts = all.parts.map((p) => (isRecord(p) ? namedPart(p) : p));
                if (asked(by, { do: 'runAccess' }) === 'yes') {
                    const wouldBe = (r) => {
                        const done = tryAccess({ do: 'decide', request: r.Id, yes: true, sameAs: r.SameAs ?? null }, freeId().id);
                        return !done.ok ? 'no' : done.alone ? 'alone' : 'yes';
                    };
                    const requests = all.requests.map((r) => (isRecord(r) ? { ...r, may: wouldBe(r), shows: shownOf(access, r, day) } : r));
                    const pointOut = all.record.flatMap((e, i) => (isRecord(e) && e.What === 'approved' && e.Want === 'super' && e.Alone === true ? [i] : []));
                    return clone({ ok: true, me: by, day, zone: access.zone, ...all, parts, requests, people: everyone(), pointOut, toSee: toSee(access.record) });
                }
                const mayAsk = (part) => asked(by, { do: 'ask', part }) === 'yes';
                const theirs = parts.filter((p) => isRecord(p) && mayAsk(p.Id));
                if (!theirs.length) return no("You can't change who has access. Please ask whoever is in charge.");
                const has = (id) => theirs.some((p) => p.Id === id);
                const about = (r) => (r.Want === 'super' ? [] : r.Want === 'place' ? [r.Part, r.Under] : [partOf(access, r)]);
                return clone({
                    ok: true, me: by, day, zone: access.zone,
                    parts: theirs.map(({ Under, ...p }) => (has(Under) ? { ...p, Under } : p)),
                    positions: entriesOf(access.positions).filter((p) => has(p.Part)),
                    requests: entriesOf(access.requests).filter((r) => r.AskedBy === by && about(r).every(has)),
                    openers: openersOf(theirs.map((p) => p.Id)),
                    people: everyone()
                });
            });
        },
        /**
         * For a super admin alone, who may have to erase someone in a department they don't open: whether anyone at all has this whole
         * name (as an erasure compares the typed one), and, when just one has, or just one with this ID `number`, their id and name.
         * Nothing else is ever told, so it is no way to see who works there.
         */
        findToErase(name, number, { by = me } = {}) {
            return asToday(by, () => {
                const no = (message) => ({ ok: false, kind: 'refused', message });
                if (!movedOver) return no(NOT_SET_UP);
                if (!counts(by)) return no(NO_ACCESS);
                if (asked(by, { do: 'erase' }) !== 'yes') return no("Only a super admin can erase a person's details.");
                const named = typeof name === 'string' && !sameName(name, '') ? eachOnce(records.teachers.filter((t) => !t[ERASED] && sameName(t.Name, name))) : [];
                const given = typeof number === 'string' ? numberText(number) : '';
                const found = given ? named.filter((t) => sameNumber(t[NUMBER], given)) : named;
                if (found.length === 1) return { ok: true, now: now(), found: 'one', id: found[0].Id, name: String(found[0].Name) };
                return { ok: true, now: now(), found: !named.length ? 'none' : found.length ? 'several' : 'otherNumber' };
            });
        },
        /** One change to access (changeAccess.ts), saved only when what it shows and warns of was seen. */
        changeAccess(change, { by = me } = {}) {
            asking(by);
            if (!movedOver) return { ok: false, kind: 'refused', message: NOT_SET_UP };
            tick(1000);
            return as(by, () => {
                const id = takeId();
                if (left.includes(by)) return notSaved('refused', 'notAUser');
                const done = tryAccess(change, id);
                if (!done.ok) return notSaved('refused', done.why, done.why === 'already' && change.do === 'eraseName' ? NAME_IS_OUT : undefined);
                if (change.do === 'decide' && change.yes && !same(change.shows, shownOf(access, onlyEntry(entriesOf(access.requests), change.request), today()))) return notSaved('changed', 'shown');
                if (done.warn && change.sure !== true) return notSaved('warn', done.warn);
                access = done.center;
                if (change.do === 'eraseName') forget(change.user);
                const made = ['requests', 'letIns', 'positions'].some((list) => entriesOf(access[list]).some((e) => e.Id === id));
                return { ok: true, alone: done.alone, id: made ? id : null };
            });
        },
        /**
         * Two teachers said to be one person, or one of a person's jobs taken apart from the others (docs/engineering/access-one-person.md):
         * { do: 'join', one, other, keep, jobs, seen }, `keep` being the one whose ID number stays, or { do: 'apart', job, jobs, seen },
         * `jobs` being every job it is about as whoever asks saw them. A call of its own, so no change through `apply` (a file's, an
         * import's, an Undo) can do either.
         */
        changePerson(change, { by = me } = {}) {
            asking(by);
            const isApart = change?.do === 'apart';
            const no = { ok: false, kind: 'refused', message: isApart ? NOT_APART : NOT_JOINED };
            if (!movedOver) return no;
            tick(1000);
            return as(by, () => {
                const done = atomically(() => {
                    if (!isApart && change?.do !== 'join') throw refused('');
                    const seen = Date.parse(change.seen ?? '');
                    if (Number.isNaN(seen)) throw refused('');
                    const said = (isApart ? takeApart : join)(change, Math.floor(seen / 1000) * 1000);
                    return { ok: true, ...(said ? { said } : {}) };
                });
                return done.ok ? done : no;
            });
        },
        /** The jobs of whoever has this one, when they have several and whoever asks opens every one of them; otherwise none, whatever the reason. */
        jobsOf(job, { by = me } = {}) {
            return asToday(by, () => {
                const theirs = jobRows() ? jobsWith(job) : [];
                const mayKnow = opensAll(theirs.map((r) => r.Job));
                const jobs = mayKnow ? theirs.map((r) => ({ id: r.Job, location: locationOf('teachers', find('Kvell_Teacher__c', r.Job)), by: (Object.hasOwn(users, r.By) ? users[r.By] : null) ?? null, at: r.At, number: r.Number })) : [];
                return { ok: true, now: now(), jobs };
            });
        },
        /**
         * The way back in (docs/engineering/access-move.md), for cloudflare/wayBack.ts alone, which settles that it may be: `user` is a super
         * admin, named from the account and by nobody Kvell can tell.
         */
        nameSuperAdmin(user) {
            if (!movedOver) return { ok: false, why: 'notMoved' };
            tick(1000);
            const done = nameSuper(access, user, { at: now(), id: takeId(), account: 'cloudflare' });
            if (!done.ok) return done;
            access = done.center;
            return { ok: true };
        },
        /** Kept in the access record, for every super admin to see: someone tried that from the account, and it came to nothing. */
        triedToName() {
            if (!movedOver) return { ok: false, why: 'notMoved' };
            if (!isRecord(access) || (!isBlank(access.record) && !Array.isArray(access.record))) return { ok: false, why: 'unreadable' };
            tick(1000);
            access = { ...access, record: [...listIn(access.record), { At: now(), What: 'triedToName', Account: 'cloudflare' }] };
            return { ok: true };
        },
        /**
         * A center's move to People and access (docs/engineering/access-move.md), for core/door/moveDesk.ts alone, which asks who may. Worked
         * out as things are now; nothing is saved.
         */
        moveLook(answers, { by = me, old = [], came = [] } = {}) {
            return as(by, () => {
                tick(0);
                const { facts, answer, day, text } = moveNow(answers, { old, came }, freeId().id);
                return clone({ facts, answer, day, at: now(), text });
            });
        },
        /**
         * The switch, all or nothing: refused, with nothing changed, unless it all comes to the same `text` as was looked at and nothing is
         * left to ask or explain. It makes the access records, their first entries and a line in each location's history, and nothing else.
         */
        moveOver(answers, { by = me, old = [], came = [], text } = {}) {
            return as(by, () => {
                const no = (why) => ({ ok: false, why });
                if (movedOver) return no('moved');
                tick(1000);
                const { id, next } = freeId();
                const looked = moveNow(answers, { old, came }, id);
                if (looked.text !== text) return no('shown');
                const { Stop, Ask, Center, Entries, Opens } = looked.answer;
                if (Stop === 'unreadable') throw new Error('The move could not be read.');
                if (Ask.length) return no('unanswered');
                if (Stop) return no('unexplained');
                const lines = history.length;
                const rest = () => JSON.stringify([records, history.slice(0, lines), [...touchedAt], [...chosen], [...removed], idLast]);
                const before = rest();
                const countBefore = n;
                const done = atomically(() => {
                    n = next;
                    access = clone({ ...Center, record: Entries });
                    movedOver = true;
                    for (const { Id } of looked.facts.Locations) {
                        here = Id;
                        log(MOVE_LABEL, 'Setup', 'Changed', MOVE_GROUP, [], null);
                    }
                    if (rest() !== before || !same(access, { ...Center, record: Entries })) throw refused('');
                    return { ok: true };
                });
                if (!done.ok) {
                    n = countBefore;
                    return no('notKept');
                }
                return clone({ ok: true, day: looked.day, opens: Opens, users: Center.users.map((u) => u.Id), supers: Center.users.filter((u) => u.Super).map((u) => u.Id), entries: Entries.length });
            });
        },
        /**
         * Once moved over: who opens each location now beside who was to, by `kept`, what `moveOver` answered. Nothing of who may is asked
         * here: the account runner may be no user of Kvell.
         */
        moveCheck(kept, { by = me } = {}) {
            return as(by, () => {
                if (!movedOver) throw new Error('This center is not moved over.');
                tick(0);
                const listed = entriesOf(handedOver()?.users);
                const were = entriesOf(kept.opens).filter((o) => !isBlank(o.After));
                const places = [...new Set([...records.centers.map((c) => c.Id), ...were.map((o) => o.Location)])].sort(byText);
                const opens = openersOf(places).flatMap(({ part, people }) => {
                    const after = new Map(were.filter((o) => o.Location === part).map((o) => [o.User, o.After]));
                    const at = new Map(people.map((p) => [p.id, p.how]));
                    return [...new Set([...after.keys(), ...at.keys()])].sort(byText).map((User) => {
                        const [After, Now] = [after.get(User) ?? null, at.get(User) ?? null];
                        return { User, Location: part, After, Now, ...(After && Now ? {} : { Entry: whatChanged(User, part, kept.entries) }) };
                    });
                });
                const supers = { said: kept.supers, now: listed.filter((u) => u.Super === true && userWhoCounts(listed, u.Id)).map((u) => u.Id) };
                const leftOut = listIn(access.leftOut).filter((id) => !userWhoCounts(listed, id));
                const named = new Set([by, ...opens.flatMap((o) => [o.User, o.Entry?.By]), ...supers.said, ...supers.now, ...leftOut].filter(isId));
                const erased = (id) => removedIn(entriesOf(access.users), id)?.Erased === true;
                const known = (of, id) => (Object.hasOwn(of, id) ? of[id] : null) ?? null;
                const people = [...named].sort(byText).map((Id) => (erased(Id) ? { Id, Name: null, Email: null, Erased: true } : { Id, Name: known(users, Id), Email: known(emails, Id) }));
                const locations = places.map((Id) => ({ Id, Name: nameText(records.centers.find((c) => c.Id === Id)) }));
                return clone({ zone: access.zone, locations, people, check: { opens, supers, leftOut } });
            });
        },
        /** One change through the door, as KvellDoor.apply answers it; `by` plays another admin. */
        apply(change, { by = me } = {}) {
            asking(by);
            let parsed = change;
            if (typeof change === 'string') {
                try {
                    parsed = JSON.parse(change);
                } catch {
                    return { ok: false, kind: 'refused', message: 'That didn\'t go through. Please reload the page and try again.' };
                }
            }
            words = parsed?.words && typeof parsed.words === 'object' ? parsed.words : {};
            tick(1000);
            return as(by, () => atomically(() => {
                if (parsed.undo) return undo(parsed.undo, parsed.location);
                const seen = Date.parse(parsed.seen ?? '');
                if (Number.isNaN(seen)) throw refused('That didn\'t go through. Please reload the page and try again.');
                if (parsed.erase) return erase(parsed, Math.floor(seen / 1000) * 1000);
                if (movedOver && parsed.taken) return keepTaken(parsed, seen);
                return run(parsed, Math.floor(seen / 1000) * 1000);
            }));
        },
        /**
         * MSG-12, as KvellController.sendMessages: each draft or failed message sent, failed with words, or
         * copied, kept in the history as one entry. `deliver(message, teacher)` may answer { status, result }
         * in place of Salesforce's email (the preview sends nothing).
         */
        send(ids, label, { by = me, deliver } = {}) {
            return as(by, () => {
                tick(1000);
                const theirs = (id) => {
                    const m = find('Kvell_Message__c', id);
                    return m !== undefined && opensHolderOf('messages', m);
                };
                if (movedOver && !(ids.length && ids.every(theirs))) {
                    return { ok: false, kind: 'refused', message: 'Nothing was sent: some of those messages are no longer available. Please reload the page.' };
                }
                const from = new Set(ids.map((id) => find('Kvell_Message__c', id)).filter(Boolean).map((m) => locationOf('messages', m)));
                if (from.size > 1) return { ok: false, kind: 'refused', message: `Those ${word('messages', 'messages')} are from more than one ${word('location', 'location')}, so nothing was sent.` };
                here = [...from][0] ?? (records.centers.length === 1 ? records.centers[0].Id : null);
                const gone = erasedIds();
                if (ids.some((id) => gone.has(find('Kvell_Message__c', id)?.Teacher__c))) {
                    return { ok: false, kind: 'refused', message: `Nothing was sent: ${ids.length === 1 ? `that ${word('message', 'message')} is` : `a ${word('message', 'message')} is`} for a person whose details were erased.` };
                }
                const results = [];
                for (const id of ids) {
                    const m = find('Kvell_Message__c', id);
                    if (!m || (m.Status__c !== 'Draft' && m.Status__c !== 'Failed')) continue;
                    const teacher = find('Kvell_Teacher__c', m.Teacher__c);
                    const outcome = deliver?.(m, teacher)
                        ?? (m.Channel__c === 'Copy' ? { status: 'Sent', result: 'Copied and sent by the admin.' }
                            : teacher?.Email__c?.trim() ? { status: 'Sent', result: 'Sent by email.' }
                                : { status: 'Failed', result: 'This teacher has no email address.' });
                    write('Kvell_Message__c', id, { Status__c: outcome.status, Result__c: outcome.result, Sent_At__c: now(), Sent_By__r: { Name: users[by] ?? null } });
                    results.push({ teacher: teacher?.Name ?? '(no name)', date: m.Date__c, status: outcome.status, result: outcome.result });
                }
                // MSG-12, as KvellController.sendMessages: all of them already sent or set aside is said, not passed over.
                if (!results.length && ids.length) {
                    const which = ids.length === 1 ? `that ${word('message', 'message')} was` : `those ${word('messages', 'messages')} were`;
                    return { ok: false, kind: 'refused', message: `Nothing was sent: ${which} already sent or set aside. Please reload the page.` };
                }
                const entryId = log(label, 'Messages', 'Sent', null, [], null);
                return { ok: true, entryId, results };
            });
        }
    };
}
