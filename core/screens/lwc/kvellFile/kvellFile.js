// @ts-check
/** @import { Id, Records } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { word, aWord } from 'c/kvellWords';
import { toCenterData, toRecordFields } from 'c/kvellRecords';
import { isEmail, lengthOf } from 'c/kvellFieldErrors';

/**
 * The Kvell file (D138, docs/protocol/file.md): everything one location holds, in one file that
 * belongs to no vendor, so a center can keep a backup or move between Kvells. This module makes the
 * file, reads one, brings one in as a new location, and checks that what arrived is what the file
 * says. Plain JavaScript with no Salesforce import: where records are read and saved is an adapter:
 *
 *   part(location, list, after) -> { records, more }   one list's records, by Id, those after `after`
 *   look(location, since) -> { now, entries }          the time now, and the changes since `since`
 *   soFar(group) -> { location, refs } or null         what this file has brought in already
 *   apply(change) -> the door's answer                 one change through Kvell's door (HIST-1)
 *
 * The file is JSON:
 *   { kvellFile: 1, id, savedAt, location, counts: { rooms: 30, … }, records: { center, words, rooms: […], … }, history: […] }
 * Its records have the rules' own names ("Rules input", docs/data.md) and plain references
 * ("teachers-12"), never a vendor's field names or ids.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * A file is typed only as far as readFile checks it (a file that isn't Kvell's may hold anything):
 * @typedef {'ageGroups' | 'rooms' | 'teachers' | 'requests' | 'usualBlocks' | 'absences' | 'programs' | 'programDays' | 'covers' | 'specialDays' | 'overrides' | 'messages' | 'messageTemplates' | 'calendarEvents' | 'dayChanges' | 'meetings'} ListName
 *   a list of records in a file (LISTS)
 * @typedef {'centers' | 'idLast' | 'roomAgeGroups' | 'specialDayRooms' | 'changes' | Exclude<ListName, 'specialDays'> | 'specialDays'} ReadName
 *   a list Salesforce is asked for (READ)
 * @typedef {{ [field: string]: unknown }} Fields a record's fields, as many as it has
 * @typedef {Fields & { ref: string, name?: unknown, label?: unknown, teacherId?: unknown, roomId?: unknown, date?: unknown, added?: unknown, replacesId?: unknown, status?: unknown, child?: unknown }} FileRecord
 *   a record in a file: its name there (`ref`), text; its references, blank or a ref in the list each names;
 *   and each field the open writes as FIELD_LIMITS says (readFile). Typed `unknown` all the same: a file
 *   made by hand may hold any field, and the fields kept in the file and not written (`added`) aren't checked
 * @typedef {{ center: Fields, words?: unknown } & Record<ListName, FileRecord[]>} FileRecords
 *   a file's records, list by list: readFile checks each list is records with refs, and the words are text
 * @typedef {Partial<Record<string, number>>} Counts how many records each list holds
 * @typedef {{ kvellFile: number, id: string, savedAt?: unknown, location?: string, counts: Counts, records: FileRecords, history?: unknown[], leftOut?: string[] }} KvellFile
 *   a file read: readFile checks `id` is text of 8 to 32 letters and digits, and answers `location` as the
 *   center's name, checked to be text; `savedAt` isn't checked. `leftOut`: what couldn't be read and was
 *   left out, said in plain words (dates edited in Salesforce by hand)
 * @typedef {KvellFile & { id: string, savedAt: string, location: string }} MadeFile a file this Kvell just made (saveFile)
 * @typedef {{ counts: Counts, problems: string[], unread: number }} Report what an opened file came to
 * @typedef {{ doing?: 'save' | 'open', done?: number, total?: number, did?: 'save' | 'open', file?: MadeFile, location?: string, name?: string, report?: Report, error?: string }} Work
 *   what fileWork shows: how it goes while it does, then what it did
 * @typedef {{ Id: Id, [field: string]: unknown }} Row a Salesforce record, as the adapter reads it
 * @typedef {Row & { CreatedDate?: string, CreatedBy?: { Name?: string } | null, Label__c?: string | null, Area__c?: string | null, Action__c?: string | null, From_File__c?: string | null }} ChangeRow
 *   a change in the history (Kvell_Change__c)
 * @typedef {Partial<Record<Exclude<ReadName, 'changes' | 'centers'>, Row[]>> & { centers?: (Row & { Name?: string })[], changes?: ChangeRow[] }} Lists
 *   Salesforce's records, list by list
 * @typedef {Fields & { id: Id }} HeldRecord a record in the rules' shape, with Salesforce's id
 * @typedef {{ center: Fields & { name?: string }, words: Fields } & Record<ListName, HeldRecord[]>} Held Salesforce's records as the file's lists
 * @typedef {{ ok?: boolean, message?: string, ids: Record<string, Id> }} DoorAnswer the door's answer: each record made's id, by its ref
 * @typedef {{
 *   part(location: Id, list: ReadName, after: Id | null): Promise<{ records: Row[], more: boolean }>,
 *   look(location: Id | null, since: string | null): Promise<{ now: string, entries: unknown[] }>,
 *   soFar(group: string): Promise<{ location: Id, refs: Record<string, Id> } | null>,
 *   apply(change: object): Promise<DoorAnswer | null | undefined>
 * }} Adapter where records are read and saved
 * @typedef {{ list: ListName, kind: string, refs: Record<string, ListName>, many?: Record<string, ListName>, named: string, day?: string, since?: boolean }} ListDef
 * @typedef {{ kind: string, key: string, parent: string, child: string }} Link
 * @typedef {{ ref: string, record: FileRecord }} Entry
 * @typedef {{ def: ListDef, rows: Entry[], linked?: Link }} Step
 * @typedef {(done: number, total: number) => void} Progress
 * @typedef {Fields & { start?: unknown, end?: unknown, openTime?: unknown, closeTime?: unknown, napStart?: unknown, napEnd?: unknown, childrenPerTeacher?: unknown, napChildrenPerTeacher?: unknown, childCount?: unknown, repeats?: unknown, dates?: unknown, kind?: unknown, roomId?: unknown, effectiveFrom?: unknown, effectiveUntil?: unknown, weekday?: unknown, ageGroupId?: unknown, staffNeeded?: unknown, place?: unknown, programId?: unknown, repeatUntil?: unknown, date?: unknown, closed?: unknown, usualStart?: unknown, usualEnd?: unknown }} RuleRecord
 *   a record as Salesforce's rules read it (SALESFORCE_RULES)
 * @typedef {'text' | 'email' | 'choice' | 'choices' | 'time' | 'date' | 'moment' | 'number' | 'yesNo' | 'weekday' | 'weekdays' | 'texts' | 'dates' | 'weeks' | 'weekMarks' | 'none'} FieldKind
 *   what a field in a file must be: a moment is a date and time, as Salesforce sends one; `none` is a field no Kvell file holds
 * @typedef {{ kind: FieldKind, max?: number, digits?: number, of?: readonly string[] }} FieldLimit
 *   a field the open writes: its kind; the most characters (a list's, joined as it is saved); the most
 *   digits of a whole number; the values a choice takes, in the rules' names
 */

export const VERSION = 1;
const AT_ONCE = 200; // the most records one save brings in, as KvellDoor.FILL_LIMIT
const CHARACTERS_AT_ONCE = 300000; // and the most text
const REASON_MAX = 80; // an absence's reason (Reason__c), and so each of the center's absence reasons

/**
 * What Salesforce is asked for, list by list (KvellFile.readPart).
 * @type {ReadName[]}
 */
const READ = [
    'centers', 'idLast', 'ageGroups', 'rooms', 'roomAgeGroups', 'teachers', 'requests', 'usualBlocks', 'absences', 'programs', 'programDays',
    'covers', 'specialDays', 'specialDayRooms', 'overrides', 'messages', 'messageTemplates', 'calendarEvents', 'dayChanges', 'meetings', 'changes'
];

/**
 * Each list of records in a file, in the order they are brought in, so a record's references are
 * always there first: its kind (kvellRecords), and which of its fields name a record of which list.
 * @type {ListDef[]}
 */
export const LISTS = [
    { list: 'ageGroups', kind: 'ageGroup', refs: {}, named: 'An age group' },
    { list: 'rooms', kind: 'room', refs: {}, many: { ageGroupIds: 'ageGroups' }, named: 'A room' },
    { list: 'teachers', kind: 'teacher', refs: {}, named: 'A teacher' },
    { list: 'requests', kind: 'request', refs: { teacherId: 'teachers', replacesId: 'requests' }, named: 'A time-off request' },
    { list: 'usualBlocks', kind: 'usualBlock', refs: { teacherId: 'teachers', roomId: 'rooms' }, named: 'A usual schedule block' },
    { list: 'absences', kind: 'absence', refs: { teacherId: 'teachers', requestId: 'requests' }, named: 'An absence' },
    { list: 'programs', kind: 'program', refs: { roomId: 'rooms', ageGroupId: 'ageGroups' }, named: 'A special program' },
    { list: 'programDays', kind: 'programDay', refs: { programId: 'programs' }, named: "A special program's day" },
    // R38 (D163): a stand-in's cover names the absent teacher whose place it takes.
    { list: 'covers', kind: 'cover', refs: { teacherId: 'teachers', roomId: 'rooms', programId: 'programs', standsInFor: 'teachers' }, named: 'A cover' },
    { list: 'specialDays', kind: 'specialDay', refs: {}, many: { roomIds: 'rooms' }, named: 'A special day' },
    { list: 'overrides', kind: 'override', refs: { roomId: 'rooms' }, named: 'A room marked fine' },
    { list: 'messages', kind: 'message', refs: { teacherId: 'teachers' }, day: 'before', named: 'A message' },
    { list: 'messageTemplates', kind: 'messageTemplate', refs: {}, named: 'Message wording' },
    // SETUP-155 (D158): a file saved before Kvell kept these has none, and opens as one with none.
    { list: 'calendarEvents', kind: 'calendarEvent', refs: {}, named: 'An event of the school calendar', since: true },
    // R43 (D195): a file saved before Kvell kept one-day changes to breaks has none.
    { list: 'dayChanges', kind: 'dayChange', refs: { teacherId: 'teachers' }, named: "A change to one day's break", since: true },
    // R44 (D195): a file saved before Kvell kept meetings has none.
    { list: 'meetings', kind: 'meeting', refs: { teacherId: 'teachers' }, named: 'Someone in a meeting', since: true }
];

/** Who made or sent a record, and when, is the vendor's to record as it is saved: kept in the file, not brought in (FILE-7). */
const KEPT_IN_FILE = new Set(['by', 'at', 'added', 'sentBy', 'editedByName']);
/** An address of this copy of Kvell's own: no use at another. */
const NOT_THE_CENTERS = ['id', 'specialDays', 'kvellEmail'];

/**
 * FILE-4: the format and length each field the open writes must have, list by list, so a file is
 * checked against them whole before anything is saved. Kvell's own contract, the same on every part
 * (docs/data.md, "Field limits"), as Salesforce's objects hold it: kvellFile.test.js checks this
 * table against them. Only formats and lengths, a text's counted as Salesforce counts it (an emoji as
 * two); which fields a record needs, and Salesforce's own validation rules, are
 * SALESFORCE_RULES. A blank passes this check; a field not here isn't written. The screens and the
 * import that write these fields keep the same limits.
 * @type {Record<'center' | ListName, Record<string, FieldLimit>>}
 */
export const FIELD_LIMITS = (() => {
    const text = (/** @type {number} */ max) => ({ kind: /** @type {const} */ ('text'), max });
    const whole = (/** @type {number} */ digits) => ({ kind: /** @type {const} */ ('number'), digits });
    const choice = (/** @type {readonly string[]} */ of) => ({ kind: /** @type {const} */ ('choice'), of });
    const TIME = { kind: /** @type {const} */ ('time') };
    const DATE = { kind: /** @type {const} */ ('date') };
    const YES_NO = { kind: /** @type {const} */ ('yesNo') };
    const NAME = text(80); // every record's name
    const LONG = text(32768);
    const CHANNELS = ['email', 'outlook', 'vonage', 'teams', 'copy'];
    return {
        center: {
            name: NAME, openTime: TIME, closeTime: TIME, openWeekdays: { kind: 'weekdays' }, timeZone: text(60),
            absenceReasons: { kind: 'texts', max: 32768 }, channels: { kind: 'choices', of: CHANNELS }, defaultChannel: choice(CHANNELS),
            setupDone: { kind: 'texts', max: 255 }, draftsOff: YES_NO, tellRoom: YES_NO, cycleWeeks: whole(1), weekMarks: { kind: 'weekMarks', max: 32768 },
            noticeHours: whole(4), formWords: text(255), noteRoomOut: YES_NO, centerContact: text(255), tellTeacher: YES_NO, teachersEmail: YES_NO, formOff: YES_NO,
            payrollHours: YES_NO, payPeriod: choice(['weekly', 'twoWeeks', 'twiceMonthly', 'monthly']), payPeriodFrom: DATE, breaksInTotals: YES_NO, lastIdNumber: whole(15)
        },
        ageGroups: { name: NAME, childrenPerTeacher: whole(3), napChildrenPerTeacher: whole(3) },
        rooms: { name: NAME, displayOrder: whole(4), active: YES_NO, childCount: whole(4), napStart: TIME, napEnd: TIME, openTime: TIME, closeTime: TIME },
        teachers: {
            name: NAME, role: choice(['lead', 'assistant', 'float', 'substitute', 'admin']), active: YES_NO, inactiveFrom: DATE, qualifiedLead: YES_NO,
            email: { kind: 'email', max: 80 }, mobile: text(40), employeeNumber: text(40), preferredChannel: choice(CHANNELS),
            // FILE-22, DATA-67: whether the person's details were erased; an erased one is "Former teacher" with nothing else of them.
            erased: YES_NO
        },
        requests: {
            source: choice(['email', 'paste', 'upload', 'form', 'teacherEmail']), kind: text(80), reason: text(80), status: choice(['new', 'accepted', 'setAside', 'replaced', 'notApproved']),
            text: LONG, from: text(255), startDate: DATE, endDate: DATE, start: TIME, end: TIME, checked: YES_NO, separate: YES_NO
        },
        usualBlocks: {
            kind: choice(['room', 'break', 'planning', 'onShift', 'available']), weekday: { kind: 'weekday' }, start: TIME, end: TIME,
            effectiveFrom: DATE, effectiveUntil: DATE, repeats: choice(['weekly', 'dates', 'every2', 'every3', 'every4']), dates: { kind: 'dates', max: 32768 },
            weeks: { kind: 'weeks', max: 40 }
        },
        absences: { date: DATE, start: TIME, end: TIME, reason: text(REASON_MAX) },
        programs: { name: NAME, active: YES_NO, place: text(80), start: TIME, end: TIME, childCount: whole(4), staffNeeded: whole(3) },
        programDays: { date: DATE, repeatUntil: DATE, skippedDates: { kind: 'dates', max: 32768 }, start: TIME, end: TIME },
        covers: { date: DATE, start: TIME, end: TIME },
        specialDays: {
            label: NAME, date: DATE, closed: YES_NO, noNewTimeOff: YES_NO, openTime: TIME, closeTime: TIME, repeatUntil: DATE, skippedDates: { kind: 'dates', max: 32768 },
            fromCalendar: text(255)
        },
        overrides: { date: DATE, start: TIME, end: TIME, note: text(255) },
        messages: {
            date: DATE, subject: text(255), body: LONG, kvellText: LONG, before: LONG, status: choice(['draft', 'sent', 'failed', 'discarded']),
            channel: choice(['email', 'copy']), kind: choice(['new', 'update', 'written', 'room', 'timeOff']), edited: YES_NO, changedSinceEdit: YES_NO, result: text(255),
            sentAt: { kind: 'moment' }, editedBy: { kind: 'none' }
        },
        messageTemplates: { name: NAME, kind: choice(['change', 'update', 'back', 'room', 'own', 'approved', 'notApproved']), subject: text(255), body: LONG, fields: { kind: 'texts', max: 1000 } },
        calendarEvents: { name: NAME, key: text(255), first: DATE, last: DATE, eventPrint: text(20), datesPrint: text(20) },
        meetings: { name: text(80), key: text(40), weekday: { kind: 'weekday' }, start: TIME, end: TIME, effectiveFrom: DATE, effectiveUntil: DATE, repeats: choice(['weekly', 'dates']), dates: { kind: 'dates', max: 32768 }, weeks: { kind: 'weeks', max: 40 } },
        dayChanges: { date: DATE, kind: choice(['break', 'planning', 'hours']), switchKey: text(40), usualStart: TIME, usualEnd: TIME, start: TIME, end: TIME }
    };
})();

/** @type {(v: unknown) => boolean} */
const isDate = (v) => {
    if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
    const d = new Date(`${v}T00:00:00Z`);
    // A month or day out of range ("2026-13-01") is no time at all, or another day ("2026-02-30").
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};
/** @type {(v: unknown) => boolean} */
const isWeekday = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7; // Monday is 1 (docs/data.md)
/** @type {(v: unknown) => boolean} */
const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
/**
 * A date and time as Salesforce sends one, or this computer's door: "2026-12-07T10:00:00.000+0000" or "…Z",
 * its offset from UTC a real one (at most 14 hours either way).
 * @type {(v: unknown) => boolean}
 */
const isMoment = (v) => {
    const m = typeof v === 'string' ? /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d):[0-5]\d(\.\d{1,3})?(?:Z|[+-](\d\d):?([0-5]\d))$/.exec(v) : null;
    const offset = m?.[4] === undefined ? 0 : Number(m[4]) * 60 + Number(m[5]);
    return Boolean(m) && isDate(m?.[1]) && isTime(m?.[2]) && offset <= 14 * 60;
};
/**
 * A text's length as Salesforce counts it: an emoji as two (an 80-character name holds 40 emoji,
 * confirmed on the org).
 * @type {(text: string) => number}
 */
/** @type {(list: unknown[]) => number} */
const joined = (list) => lengthOf(list.join(',')); // as saved: one character between each
/** @type {(v: unknown, limit: FieldLimit) => boolean} */
function fitsLimit(v, { kind, max = Infinity, digits = 0, of = [] }) {
    if (kind === 'text') return typeof v === 'string' && lengthOf(v) <= max;
    if (kind === 'email') return typeof v === 'string' && lengthOf(v) <= max && isEmail(v);
    if (kind === 'choice') return typeof v === 'string' && of.includes(v);
    if (kind === 'choices') return Array.isArray(v) && v.every((x) => typeof x === 'string' && of.includes(x));
    if (kind === 'time') return isTime(v);
    if (kind === 'date') return isDate(v);
    if (kind === 'moment') return isMoment(v);
    if (kind === 'number') return typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 10 ** digits;
    if (kind === 'yesNo') return typeof v === 'boolean';
    if (kind === 'weekday') return isWeekday(v);
    if (kind === 'weekdays') return Array.isArray(v) && v.every(isWeekday);
    if (kind === 'texts') return Array.isArray(v) && v.every((x) => typeof x === 'string') && joined(v) <= max;
    // A list of dates; one that isn't a date is left out first (undated), as Salesforce may hold one edited by hand.
    if (kind === 'dates') return Array.isArray(v) && v.every(isDate) && joined(v) <= max;
    // R45: a block's weeks of the cycle, and the weeks numbered on the calendar, as they are saved.
    if (kind === 'weeks') return Array.isArray(v) && v.every((w) => Number.isInteger(w) && w >= 1 && w <= 8) && joined(v) <= max;
    if (kind === 'weekMarks') {
        return Array.isArray(v) && v.every((m) => isDate(m?.date) && Number.isInteger(m?.week) && m.week >= 1 && m.week <= 8)
            && joined(v.map((m) => `${m.date}:${m.week}`)) <= max;
    }
    return false;
}
/** @type {(record: Fields, limits: Record<string, FieldLimit>) => boolean} */
const fits = (record, limits) => Object.entries(limits).every(([key, limit]) => isBlank(record[key]) || fitsLimit(record[key], limit));

/**
 * FILE-4: a list of dates with the entries that aren't dates left out, and how many were. A skipped date
 * or a block's chosen date can be edited straight in Salesforce, so a real file may hold one Kvell can't read.
 * @param {FileRecord} record
 * @param {string} key
 * @returns {number}
 */
function undated(record, key) {
    const list = record[key];
    if (!Array.isArray(list)) return 0;
    const dates = list.filter(isDate);
    record[key] = dates;
    return list.length - dates.length;
}

/**
 * Blank as Salesforce saves it: it trims a text's spaces, tabs and line breaks at both ends (tried on the
 * org: a program's place of spaces is saved as none), so text of nothing else is blank. Other characters
 * below the space count the same, as Java's trim treats them (not tried).
 * @type {(v: unknown) => boolean}
 */
const emptyAsSaved = (v) => isBlank(v) || (typeof v === 'string' && [...v].every((c) => c.charCodeAt(0) <= 32));
/** @type {(v: unknown) => boolean} a time not on five minutes, as Salesforce's On_Five_Minutes rules: a blank one is on */
const offFive = (v) => !emptyAsSaved(v) && Number(String(v).slice(3)) % 5 !== 0;
/** @type {(start: unknown, end: unknown) => boolean} both times there and the end not after the start */
const notAfter = (start, end) => !emptyAsSaved(start) && !emptyAsSaved(end) && String(end) <= String(start);
/** @type {(a: unknown, b: unknown) => boolean} one there and not the other */
const oneOf = (a, b) => emptyAsSaved(a) !== emptyAsSaved(b);

/**
 * FILE-4 (rust-plan follow-up 11): what Salesforce itself asks of a record the open writes, list by
 * list, so a file breaking it is refused before anything is saved, the same on every part, rather than
 * stopping part way on Salesforce (and coming in as it is everywhere else). `needs`: the fields it
 * requires, the record it hangs off among them; `rules`: each of its validation rules, by the rule's
 * own name, true when a record breaks it. kvellFile.test.js checks both against Salesforce's objects,
 * and the cases in docs/data.md ("What Salesforce requires") say them in words.
 * @type {Partial<Record<'center' | ListName, { needs?: string[], rules?: Record<string, (r: RuleRecord) => boolean> }>>}
 */
export const SALESFORCE_RULES = {
    center: {
        needs: ['openTime', 'closeTime', 'openWeekdays', 'timeZone'],
        rules: { Close_After_Open: (r) => notAfter(r.openTime, r.closeTime), Open_On_Five_Minutes: (r) => offFive(r.openTime) || offFive(r.closeTime) }
    },
    ageGroups: {
        needs: ['childrenPerTeacher'],
        rules: { Ratio_At_Least_One: (r) => Number(r.childrenPerTeacher) < 1 || (!emptyAsSaved(r.napChildrenPerTeacher) && Number(r.napChildrenPerTeacher) < 1) }
    },
    rooms: {
        needs: ['childCount'],
        rules: {
            Child_Count_Not_Negative: (r) => Number(r.childCount) < 0,
            Close_After_Open: (r) => notAfter(r.openTime, r.closeTime),
            Hours_On_Five_Minutes: (r) => offFive(r.openTime) || offFive(r.closeTime),
            Nap_Both_Or_Neither: (r) => oneOf(r.napStart, r.napEnd),
            Nap_End_After_Start: (r) => notAfter(r.napStart, r.napEnd),
            Nap_On_Five_Minutes: (r) => offFive(r.napStart) || offFive(r.napEnd)
        }
    },
    teachers: { needs: ['role'] },
    requests: { needs: ['source', 'status'] },
    usualBlocks: {
        needs: ['teacherId', 'kind', 'start', 'end'],
        rules: {
            // A block with no repeat is weekly, Salesforce's default.
            Dates_Needed: (r) => r.repeats === 'dates' && emptyAsSaved(r.dates),
            End_After_Start: (r) => notAfter(r.start, r.end),
            On_Five_Minutes: (r) => offFive(r.start) || offFive(r.end),
            Room_Needed: (r) => r.kind === 'room' && emptyAsSaved(r.roomId),
            Room_Only_For_Room: (r) => r.kind !== 'room' && !emptyAsSaved(r.roomId),
            Until_After_From: (r) => !emptyAsSaved(r.effectiveFrom) && !emptyAsSaved(r.effectiveUntil) && String(r.effectiveUntil) < String(r.effectiveFrom),
            Weekday_Needed: (r) => r.repeats !== 'dates' && emptyAsSaved(r.weekday)
        }
    },
    absences: {
        needs: ['teacherId', 'date'],
        rules: {
            End_After_Start: (r) => notAfter(r.start, r.end),
            On_Five_Minutes: (r) => offFive(r.start) || offFive(r.end),
            Times_Both_Or_Neither: (r) => oneOf(r.start, r.end)
        }
    },
    programs: {
        needs: ['start', 'end'],
        rules: {
            End_After_Start: (r) => notAfter(r.start, r.end),
            Need_One_Way: (r) => !emptyAsSaved(r.ageGroupId) && (!emptyAsSaved(r.staffNeeded) || emptyAsSaved(r.childCount) || Number(r.childCount) < 1),
            On_Five_Minutes: (r) => offFive(r.start) || offFive(r.end),
            Room_Or_Place: (r) => !oneOf(r.roomId, r.place)
        }
    },
    programDays: {
        needs: ['programId', 'date'],
        rules: {
            End_After_Start: (r) => notAfter(r.start, r.end),
            On_Five_Minutes: (r) => offFive(r.start) || offFive(r.end),
            Repeat_After_Date: (r) => !emptyAsSaved(r.repeatUntil) && String(r.repeatUntil) <= String(r.date)
        }
    },
    covers: {
        needs: ['teacherId', 'date', 'start', 'end'],
        rules: {
            End_After_Start: (r) => notAfter(r.start, r.end),
            On_Five_Minutes: (r) => offFive(r.start) || offFive(r.end),
            Room_Or_Program: (r) => !oneOf(r.roomId, r.programId)
        }
    },
    specialDays: {
        needs: ['date'],
        rules: {
            Close_After_Open: (r) => notAfter(r.openTime, r.closeTime),
            Closed_Or_Times: (r) => r.closed === true && (!emptyAsSaved(r.openTime) || !emptyAsSaved(r.closeTime)),
            On_Five_Minutes: (r) => offFive(r.openTime) || offFive(r.closeTime),
            Repeat_After_Date: (r) => !emptyAsSaved(r.repeatUntil) && String(r.repeatUntil) <= String(r.date),
            // R47: a day that takes no new time off may change nothing else.
            Something_To_Change: (r) => r.closed !== true && r['noNewTimeOff'] !== true && emptyAsSaved(r.openTime) && emptyAsSaved(r.closeTime)
        }
    },
    overrides: {
        needs: ['roomId', 'date', 'start', 'end'],
        rules: { End_After_Start: (r) => notAfter(r.start, r.end), On_Five_Minutes: (r) => offFive(r.start) || offFive(r.end) }
    },
    messages: { needs: ['teacherId', 'status'] },
    meetings: {
        needs: ['teacherId', 'name', 'key', 'start', 'end'],
        rules: {
            Dates_Needed: (r) => r.repeats === 'dates' && emptyAsSaved(r.dates),
            End_After_Start: (r) => notAfter(r.start, r.end),
            On_Five_Minutes: (r) => offFive(r.start) || offFive(r.end),
            Until_After_From: (r) => !emptyAsSaved(r.effectiveFrom) && !emptyAsSaved(r.effectiveUntil) && String(r.effectiveUntil) < String(r.effectiveFrom),
            Weekday_Needed: (r) => r.repeats !== 'dates' && emptyAsSaved(r.weekday)
        }
    },
    dayChanges: {
        needs: ['teacherId', 'date', 'kind'],
        rules: {
            End_After_Start: (r) => notAfter(r.start, r.end) || notAfter(r.usualStart, r.usualEnd),
            On_Five_Minutes: (r) => offFive(r.start) || offFive(r.end) || offFive(r.usualStart) || offFive(r.usualEnd),
            Times_Both_Or_Neither: (r) => oneOf(r.start, r.end) || oneOf(r.usualStart, r.usualEnd),
            Usual_Or_Times: (r) => emptyAsSaved(r.usualStart) && emptyAsSaved(r.start)
        }
    }
};

/** @type {(list: 'center' | ListName, record: Fields) => boolean} */
function breaksSalesforce(list, record) {
    const { needs = [], rules = {} } = SALESFORCE_RULES[list] ?? {};
    return needs.some((field) => emptyAsSaved(record[field])) || Object.values(rules).some((breaks) => breaks(record));
}

/**
 * FILE-4: the center's absence reasons with any longer than an absence's reason holds (80 characters,
 * as Salesforce counts them) left out, and how many were. The list can be edited straight in Salesforce,
 * which keeps it whole, but no absence could then be saved with that reason.
 * @param {FileRecord} center
 * @returns {number}
 */
function overlong(center) {
    const list = center['absenceReasons'];
    if (!Array.isArray(list)) return 0;
    const kept = list.filter((reason) => lengthOf(String(reason)) <= REASON_MAX);
    center['absenceReasons'] = kept;
    return list.length - kept.length;
}

export class FileError extends Error {}

const GONE = 'gone'; // a room or program removed since

/** @type {(v: unknown) => boolean} */
const isBlank = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
/** @type {(record: Fields) => Fields} */
const full = (record) => Object.fromEntries(Object.entries(record).filter(([, v]) => !isBlank(v)));
/** @type {(record: Fields, keys: readonly string[]) => Fields} */
const without = (record, keys) => Object.fromEntries(Object.entries(record).filter(([k]) => !keys.includes(k)));

// ---------- saving a file ----------

/**
 * Everything at `location` as a file (FILE-1). Saved again when something changed meanwhile (FILE-2).
 * @param {Adapter} adapter
 * @param {Id} location
 * @param {{ id: string, savedAt: string }} made
 * @param {Progress} [progress]
 * @returns {Promise<MadeFile>}
 */
export async function saveFile(adapter, location, { id, savedAt }, progress = () => {}) {
    for (let again = 0; again < 2; again++) {
        const { now } = await adapter.look(location, null);
        /** @type {Lists} */
        const lists = {};
        for (const [i, list] of READ.entries()) {
            progress(i, READ.length);
            lists[list] = await readList(adapter, location, list);
        }
        const { entries } = await adapter.look(location, now);
        if (!entries.length) return fileOf(lists, { id, savedAt });
    }
    throw new FileError('Something changed here while the file was being made. Please try again.');
}

/**
 * @param {Adapter} adapter
 * @param {Id} location
 * @param {ReadName} list
 * @returns {Promise<Row[]>}
 */
async function readList(adapter, location, list) {
    const records = [];
    let more = true;
    while (more) {
        const part = await adapter.part(location, list, records.at(-1)?.Id ?? null);
        records.push(...part.records);
        more = part.more;
    }
    return records;
}

/**
 * Salesforce's records, every list whole, as a file.
 * @param {Lists} lists
 * @param {{ id: string, savedAt: string }} made
 * @returns {MadeFile}
 */
export function fileOf(lists, { id, savedAt }) {
    const data = held(lists);
    const refs = new Map(); // a record's id -> its name in the file
    for (const { list } of LISTS) data[list].forEach((r, i) => refs.set(r.id, `${list}-${i + 1}`));
    /** @type {(value: unknown, what: string) => unknown} */
    const named = (value, what) => {
        if (isBlank(value)) return value;
        if (!refs.has(value)) throw new FileError(`The file couldn't be made: ${what.charAt(0).toLowerCase()}${what.slice(1)} names something that isn't here.`);
        return refs.get(value);
    };
    // Its lists are each set just below (the cast).
    const records = /** @type {FileRecords} */ ({ center: data.center, words: data.words });
    // Every record's id was given its ref just above (the cast).
    for (const def of LISTS) records[def.list] = data[def.list].map((r) => /** @type {FileRecord} */ (full({ ...translated(def, r, (v) => named(v, def.named), (v) => refs.get(v) ?? GONE), ref: refs.get(r.id) })));
    const counts = Object.fromEntries(LISTS.map(({ list }) => [list, records[list].length]));
    const history = (lists.changes ?? []).map((c) =>
        full({ at: c.CreatedDate, by: c.CreatedBy?.Name, label: c.Label__c, area: c.Area__c, action: c.Action__c, from: c.From_File__c })
    );
    return { kvellFile: VERSION, id, savedAt, location: data.center.name ?? '', counts, records, history };
}

/**
 * Salesforce's records as the file's lists, with Salesforce's ids.
 * @param {Lists} lists
 * @returns {Held}
 */
function held(lists) {
    // toCenterData gives the center (its special days among it), its words and every other list, each
    // record with its id (CenterData); here each is held as plain fields, as a file writes them (the cast).
    const data = /** @type {{ center: Fields & { specialDays: HeldRecord[] }, words?: Fields } & Record<Exclude<ListName, 'specialDays'>, HeldRecord[]>} */ (toCenterData(lists));
    // Its lists are each set just below (the cast).
    const out = /** @type {Held} */ ({ center: full(without(data.center, NOT_THE_CENTERS)), words: data.words ?? {} });
    for (const { list } of LISTS) out[list] = list === 'specialDays' ? data.center.specialDays : data[list];
    // A request's reason is the field as it is; `kind` is the same one read another way. Who edited a message is a vendor's id.
    // Taking out another field keeps each record's id (the casts, these three lines).
    out.requests = /** @type {HeldRecord[]} */ (out.requests.map((r) => without(r, ['kind'])));
    out.messages = /** @type {HeldRecord[]} */ (out.messages.map((m) => without(m, ['editedBy'])));
    out.overrides = /** @type {HeldRecord[]} */ (out.overrides.map((o) => without(o, ['byId'])));
    return out;
}

/**
 * A record with every reference given through `name`, and no id of its own.
 * @param {ListDef} def
 * @param {Fields} record
 * @param {(ref: unknown) => unknown} name
 * @param {(ref: unknown) => unknown} loosely
 * @returns {Fields}
 */
function translated({ refs, many = {}, day }, record, name, loosely) {
    const out = without(record, ['id', 'ref']);
    for (const key of Object.keys(refs)) if (!isBlank(out[key])) out[key] = name(out[key]);
    // A link's field, not blank, is a list: Salesforce's, or a file's as readFile checks (the cast).
    for (const key of Object.keys(many)) if (!isBlank(out[key])) out[key] = /** @type {unknown[]} */ (out[key]).map(name);
    if (day && out[day]) out[day] = dayTranslated(out[day], loosely);
    return out;
}

/**
 * The teacher's day as it was when a message began (MSG-2) names rooms and programs, which may have been removed since;
 * a room message's (MSG-501) also names who was covering there.
 * @param {unknown} text
 * @param {(ref: unknown) => unknown} name
 * @returns {string}
 */
function dayTranslated(text, name) {
    try {
        // A teacher's day as its message began, its pieces each with a room or rooms; JSON.parse reads
        // anything as text, and what isn't such a list throws and is caught below (the casts).
        return JSON.stringify(/** @type {{ roomId?: unknown, roomIds?: unknown[], teacherId?: unknown }[]} */ (JSON.parse(/** @type {string} */ (text))).map((s) => ({
            ...s, ...(s.roomId ? { roomId: name(s.roomId) } : {}), ...(s.roomIds ? { roomIds: s.roomIds.map(name) } : {}), ...(s.teacherId ? { teacherId: name(s.teacherId) } : {})
        })));
    } catch {
        return ''; // not one Kvell can read: it would count as an empty day there, too
    }
}

// ---------- reading a file ----------

/**
 * The text of a file, read and checked whole before anything is saved (FILE-4). Throws FileError in plain words.
 * @param {string} text
 * @returns {KvellFile}
 */
export function readFile(text) {
    let file;
    try {
        file = JSON.parse(text);
    } catch {
        throw new FileError("That isn't a Kvell file, or it is damaged.");
    }
    if (!file || typeof file !== 'object' || !Number.isInteger(file.kvellFile)) throw new FileError("That isn't a Kvell file.");
    if (file.kvellFile > VERSION) throw new FileError('That file is from a newer Kvell. Please update this Kvell first.');
    const damaged = () => new FileError('That Kvell file is damaged. Please save a new one.');
    const { records } = file;
    if (file.kvellFile < 1 || typeof file.id !== 'string' || !/^[A-Za-z0-9]{8,32}$/.test(file.id) || !records || typeof records !== 'object') throw damaged();
    const { center } = records;
    if (!center?.name || !center.openTime || !center.closeTime || !center.timeZone || !Array.isArray(center.openWeekdays)) throw damaged();
    if (!fits(center, FIELD_LIMITS.center) || breaksSalesforce('center', center)) throw damaged();
    const reasonsOut = overlong(center);
    // FILE-1, FILE-7: what is the copy's own (its id, Kvell's email address) is never brought in, even from a file made by hand.
    records.center = without(center, NOT_THE_CENTERS);
    // The center's words: each renamed word as text (DATA-27).
    const { words } = records;
    if (!isBlank(words) && (typeof words !== 'object' || Array.isArray(words) || !Object.values(words).every((w) => typeof w === 'string') || JSON.stringify(words).length > 32768)) throw damaged();
    const lists = new Map();
    // Every name once in the whole file, as records are found by name when it opens: never one every
    // object has (constructor), the center's own, or one with a colon, as a link between two is named.
    const names = new Set(['center']);
    let skipped = 0;
    let chosen = 0;
    /** @type {Set<FileRecord>} a block on chosen dates none of which could be read */
    const undatedBlocks = new Set();
    for (const { list, since } of LISTS) {
        const older = since && records[list] === undefined && file.counts?.[list] === undefined;
        if (older) records[list] = [];
        const rows = records[list];
        // Every record the file says it holds, and no name used twice: one cut short or edited is never half brought in.
        if (!Array.isArray(rows) || rows.length !== (older ? 0 : file.counts?.[list])) throw damaged();
        if (rows.some((r) => !r || typeof r !== 'object' || typeof r.ref !== 'string')) throw damaged();
        for (const { ref } of rows) {
            if (!ref || names.has(ref) || ref in {} || ref.includes(':')) throw damaged();
            names.add(ref);
        }
        lists.set(list, new Set(rows.map((r) => r.ref)));
        for (const r of rows) {
            if (list === 'usualBlocks') {
                const lost = undated(r, 'dates');
                // Only a block on chosen dates uses them; another's leftover entries go without a word.
                // On chosen dates with none left, Salesforce refuses it (Dates_Needed): the whole block is left out.
                if (lost && r.repeats === 'dates' && !/** @type {unknown[]} */ (r.dates).length) undatedBlocks.add(r);
                else if (r.repeats === 'dates') chosen += lost;
            }
            if (list === 'specialDays' || list === 'programDays') skipped += undated(r, 'skippedDates');
        }
        if (rows.some((r) => !fits(r, FIELD_LIMITS[list]))) throw damaged();
    }
    for (const { list, refs, many = {} } of LISTS) {
        /** @type {(target: ListName, value: unknown) => boolean} */
        const known = (target, value) => isBlank(value) || lists.get(target).has(value);
        for (const r of records[list]) {
            if (Object.entries(refs).some(([key, target]) => !known(target, r[key]))) throw damaged();
            // A link names a record each time: no blank among them.
            if (Object.entries(many).some(([key, target]) => !isBlank(r[key]) && !(Array.isArray(r[key]) && r[key].every((v) => !isBlank(v) && known(target, v))))) throw damaged();
        }
    }
    layersOf(records.requests);
    /** @type {(ref: unknown, list: 'teachers' | 'rooms') => string} */
    const nameOf = (ref, list) => String(records[list].find((/** @type {FileRecord} */ x) => x.ref === ref)?.name ?? '').trim();
    const blocksLeftOut = [...undatedBlocks].map((b) => {
        const teacher = nameOf(b.teacherId, 'teachers');
        const room = nameOf(b.roomId, 'rooms');
        return `A usual schedule block${teacher ? ` for ${teacher}` : ''}${room ? ` in ${room}` : ''} was left out, as none of its chosen dates could be read.`;
    });
    records.usualBlocks = records.usualBlocks.filter((/** @type {FileRecord} */ b) => !undatedBlocks.has(b));
    // What Salesforce requires, and its own rules, once what is left out has been (a block on chosen dates with none).
    if (LISTS.some(({ list }) => records[list].some((/** @type {FileRecord} */ r) => breaksSalesforce(list, r)))) throw damaged();
    // FILE-11 (D163): a usual block's first date, kept by an older Kvell for a block every 2, 3 or 4 weeks, is
    // kept no longer; the block itself comes in as it was (its repeat too), shown for the admin to change.
    records.usualBlocks = records.usualBlocks.map((/** @type {Fields} */ b) => without(b, ['firstDate']));
    /** @type {(n: number, one: string, many: string) => string} */
    const said = (n, one, many) => (n === 1 ? `1 ${one} couldn't be read and was left out.` : `${n} ${many} couldn't be read and were left out.`);
    // At the source a block with a date it can't read never applies; here its good dates do, so the line says so.
    const leftOut = [
        ...(skipped ? [said(skipped, 'skipped date', 'skipped dates')] : []),
        ...(chosen === 1 ? ["1 chosen date of a usual schedule block couldn't be read and was left out; the rest of that block's dates now apply."] : []),
        ...(chosen > 1 ? [`${chosen} chosen dates of usual schedule blocks couldn't be read and were left out; the rest of those blocks' dates now apply.`] : []),
        ...blocksLeftOut,
        ...(reasonsOut === 1 ? [`1 absence reason was longer than an absence holds (${REASON_MAX} characters) and was left out.`] : []),
        ...(reasonsOut > 1 ? [`${reasonsOut} absence reasons were longer than an absence holds (${REASON_MAX} characters) and were left out.`] : [])
    ];
    return { ...file, location: center.name, history: Array.isArray(file.history) ? file.history : [], ...(leftOut.length ? { leftOut } : {}) };
}

/**
 * What a file's records are called in the history: never an absence's reason or a message's text (D25).
 * @param {ListDef} def
 * @param {FileRecord} r
 * @returns {string}
 */
function nameIn({ list, named }, r) {
    // A name or label is text or blank, as readFile checks (the casts, both lines).
    if (['ageGroups', 'rooms', 'teachers', 'programs', 'messageTemplates'].includes(list)) return /** @type {string | null | undefined} */ (r.name)?.trim() || named;
    return list === 'specialDays' ? /** @type {string | null | undefined} */ (r.label)?.trim() || named : named;
}

/**
 * The same, said to the admin so it can be found: "A cover for Ana Example on December 7". Never a reason.
 * @param {ListDef} def
 * @param {FileRecord} r
 * @param {KvellFile} file
 * @returns {string}
 */
function calledIn(def, r, file) {
    const named = nameIn(def, r);
    const whose = r.teacherId ? file.records.teachers.find((t) => t.ref === r.teacherId)?.name : r.roomId && file.records.rooms.find((x) => x.ref === r.roomId)?.name;
    // RegExp's test reads anything as text, so the cast changes nothing.
    const day = /^\d{4}-\d\d-\d\d$/.test(/** @type {string} */ (r.date ?? '')) ? new Date(`${r.date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
    return `${named}${whose ? ` for ${whose}` : ''}${day ? ` on ${day}` : ''}`;
}

// ---------- opening a file ----------

/**
 * Brings a file in as a new location (FILE-5), part by part, then reads it all back and compares
 * (FILE-6). Answers { ok: true, location, report } or { ok: false, message, location }. Called again
 * with the same file after a failure, it goes on from where it stopped (FILE-8), under the name it has there.
 * `from`: the location shown, or null when there is none yet. `others`: the names of those there are.
 * @param {Adapter} adapter
 * @param {KvellFile} file
 * @param {{ name: string, words?: CenterWords, from?: Id | null, others?: readonly string[] }} options
 * @param {Progress} [progress]
 * @returns {Promise<{ ok: true, location: Id, name: string, report: Report } | { ok: false, message?: string, location: Id | null }>}
 */
export async function openFile(adapter, file, { name, words = {}, from = null, others = [] }, progress = () => {}) {
    const group = `file:${file.id}`;
    const begun = await adapter.soFar(group);
    let location = begun?.location ?? null;
    const ids = { ...(begun?.refs ?? {}) };
    const { now } = await adapter.look(location ?? from, null);
    const base = { area: 'Setup', action: 'Added', group, seen: now, words };
    if (!location) {
        if (others.some((n) => n.trim().toLowerCase() === name.toLowerCase())) return { ok: false, message: `There is already ${aWord('location', words)} called ${name}.`, location };
        const { center } = file.records;
        const { apiName, fields } = toRecordFields('center', full({ ...without(center, ['lastIdNumber']), name, words: Object.keys(file.records.words ?? {}).length ? file.records.words : undefined }));
        const answer = await adapter.apply({ ...base, label: `Added ${name} from a Kvell file`, location: from, steps: [{ op: 'create', o: apiName, ref: 'center', fields, name, ...(isBlank(center['lastIdNumber']) ? {} : { idLast: center['lastIdNumber'] }) }] });
        if (!answer?.ok) return { ok: false, message: answer?.message, location: null };
        // The center was made under the ref `center`, so the door gives its id by that name (the cast).
        location = /** @type {{ center: Id }} */ (answer.ids).center;
    }
    const steps = stepsOf(file);
    let done = 0;
    progress(0, steps.length);
    for (const { def, rows, linked } of steps) {
        const left = rows.filter(({ ref }) => !(ref in ids));
        if (left.length) {
            const { apiName } = toRecordFields(linked?.kind ?? def.kind, {});
            const records = left.map(({ ref, record }) => ({ ref, name: nameIn(def, record), called: calledIn(def, record, file), fields: linked ? linkFields(linked, record, ids) : fieldsIn(def, record, ids) }));
            const label = `${records.length === 1 ? '1 record' : `${records.length} records`} from a Kvell file`;
            const answer = await adapter.apply({ ...base, label, location, steps: [{ op: 'fill', o: apiName, records }] });
            if (!answer?.ok) return { ok: false, message: answer?.message, location };
            Object.assign(ids, answer.ids);
        }
        progress(++done, steps.length);
    }
    /** @type {Lists} */
    const lists = {};
    for (const list of READ.filter((l) => l !== 'changes')) lists[list] = await readList(adapter, location, list);
    // Every list but the changes was just read, the location's own center among them (the cast).
    const called = begun ? /** @type {(Row & { Name: string })[]} */ (lists.centers)[0].Name : name;
    return { ok: true, location, name: called, report: compared(file, lists, ids, called) };
}

/** @type {Record<string, Link>} */
const LINKS = {
    rooms: { kind: 'roomAgeGroup', key: 'ageGroupIds', parent: 'roomId', child: 'ageGroupId' },
    specialDays: { kind: 'specialDayRoom', key: 'roomIds', parent: 'specialDayId', child: 'roomId' }
};

/**
 * The saves a file takes, in order: [{ def, rows: [{ ref, record }], linked? }].
 * @param {KvellFile} file
 * @returns {Step[]}
 */
function stepsOf(file) {
    const steps = [];
    for (const def of LISTS) {
        // FILE-21: the teachers who hold a number come first, so one the file holds is never displaced by a number made for another (DATA-66).
        const held = (/** @type {FileRecord} */ r) => String(r['employeeNumber'] ?? '').trim() !== '';
        const rows = def.list === 'teachers' ? [...file.records[def.list].filter(held), ...file.records[def.list].filter((r) => !held(r))] : file.records[def.list];
        for (const layer of def.list === 'requests' ? layersOf(rows) : [rows]) {
            for (const part of inParts(layer.map((record) => ({ ref: record.ref, record })))) steps.push({ def, rows: part });
        }
        const linked = LINKS[def.list];
        if (!linked) continue;
        // A link's field is a list, as readFile checks (the cast).
        const pairs = rows.flatMap((r) => [...new Set(/** @type {unknown[]} */ (r[linked.key] ?? []))].map((child) => ({ ref: `${r.ref}:${child}`, record: { ...r, child } })));
        for (const part of inParts(pairs)) steps.push({ def, rows: part, linked });
    }
    return steps;
}

/**
 * Requests in layers: each after the one it changes (LEAVE-26). One that changes itself, round and round, can't be.
 * @param {FileRecord[]} requests
 * @returns {FileRecord[][]}
 */
function layersOf(requests) {
    const layers = [];
    let left = [...requests].sort((a, b) => String(a.added ?? '').localeCompare(String(b.added ?? '')));
    while (left.length) {
        const waiting = new Set(left.map((r) => r.ref));
        // What a request changes is blank or a request's ref, as readFile checks; a blank is no ref, so
        // has answers false (the casts, here and below).
        const layer = left.filter((r) => !waiting.has(/** @type {string} */ (r.replacesId)));
        if (!layer.length) throw new FileError('That Kvell file is damaged. Please save a new one.');
        layers.push(layer);
        left = left.filter((r) => waiting.has(/** @type {string} */ (r.replacesId)));
    }
    return layers;
}

/**
 * @param {Entry[]} rows
 * @returns {Entry[][]}
 */
function inParts(rows) {
    /** @type {Entry[][]} */
    const parts = [];
    let size = 0;
    for (const row of rows) {
        const length = JSON.stringify(row.record).length;
        // There is a last part: there are parts, just checked (the cast).
        if (!parts.length || /** @type {Entry[]} */ (parts.at(-1)).length >= AT_ONCE || size + length > CHARACTERS_AT_ONCE) {
            parts.push([]);
            size = 0;
        }
        // There is a last part: one was pushed just above when there were none (the cast).
        /** @type {Entry[]} */ (parts.at(-1)).push(row);
        size += length;
    }
    return parts;
}

/**
 * @param {ListDef} def
 * @param {FileRecord} record
 * @param {Record<string, Id>} ids
 * @returns {Fields}
 */
function fieldsIn(def, record, ids) {
    // A reference is a ref, as readFile checks, and a blank one never reaches here (translated); so is
    // each of a link list's entries, never blank. A day's rooms are looked up as text, as indexing
    // reads anything (the casts).
    const { sentAt, ...rest } = full(without(translated(def, record, (ref) => ids[/** @type {string} */ (ref)], (ref) => ids[/** @type {string} */ (ref)] ?? ref), [...KEPT_IN_FILE]));
    const { fields } = toRecordFields(def.kind, rest);
    return sentAt ? { ...fields, Sent_At__c: sentAt } : fields;
}

/**
 * @param {Link} link
 * @param {FileRecord} record
 * @param {Record<string, Id>} ids
 * @returns {Fields}
 */
function linkFields({ kind, parent, child }, record, ids) {
    // A link's child is a ref of the right list, never blank, as readFile checks (the casts, both lines).
    const { fields } = toRecordFields(kind, { [parent]: ids[record.ref], [child]: ids[/** @type {string} */ (record.child)] });
    return { ...fields, Unique_Key__c: `${ids[record.ref]}:${ids[/** @type {string} */ (record.child)]}` }; // DATA-8
}

// ---------- the check that it all arrived (FILE-6) ----------

/** @type {(v: unknown) => string} */
const plain = (v) => {
    if (typeof v === 'string') return v.replace(/\r\n/g, '\n').trim();
    if (Array.isArray(v)) return JSON.stringify([...new Set(v.map(plain))].sort());
    if (v && typeof v === 'object') return JSON.stringify(Object.entries(v).filter(([, x]) => !isBlank(x)).sort(([a], [b]) => a.localeCompare(b)));
    return String(v);
};
// Date.parse reads anything as text, so the cast changes nothing.
/** @type {(v: unknown) => number} */
const when = (v) => Math.floor(Date.parse(/** @type {string} */ (v)) / 1000); // Salesforce keeps whole seconds
/** @type {(key: string, a: unknown, b: unknown) => boolean} */
const same = (key, a, b) => (isBlank(a) && isBlank(b)) || a === b || (key === 'sentAt' ? when(a) === when(b) : !isBlank(a) && !isBlank(b) && plain(a) === plain(b));
/**
 * A tick that isn't there is one not made.
 * @type {(a: Fields, b: Fields) => boolean}
 */
const differs = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].some((k) => !KEPT_IN_FILE.has(k) && !same(k, a[k] === false ? null : a[k], b[k] === false ? null : b[k]));

/**
 * A teacher without its ID number (the door makes one for a teacher whose file has none, and a new one where the file's is held here; FILE-21), any other record as it is.
 * @param {ListDef} def
 * @param {Fields} record
 * @returns {Fields}
 */
const sansNumber = (def, record) => (def.list === 'teachers' ? without(record, ['employeeNumber']) : record);

/**
 * What the file says against what is there: { counts: { rooms: 30, … }, problems: ['…'] }, no problems when everything arrived.
 * @param {KvellFile} file
 * @param {Lists} lists
 * @param {Record<string, Id>} ids
 * @param {string} name
 * @returns {Report}
 */
export function compared(file, lists, ids, name) {
    const data = held(lists);
    const problems = [];
    const center = word('center', /** @type {Fields} */ (file.records.words ?? {}));
    // FILE-21: the center's last ID number is the keeper's own bookkeeping (opening makes it grow), never a difference.
    if (differs(without({ ...file.records.center, name }, ['lastIdNumber']), without(data.center, ['lastIdNumber']))) problems.push(`The ${center}'s details aren't the same.`);
    // A file's words are blank or words, each as text, as readFile checks (the cast).
    if (differs(/** @type {Fields} */ (file.records.words ?? {}), data.words)) problems.push(`The ${center}'s words aren't the same.`);
    /** @type {Record<string, number>} */
    const counts = {};
    for (const def of LISTS) {
        const there = new Map(data[def.list].map((r) => [r.id, r]));
        counts[def.list] = 0;
        for (const r of file.records[def.list]) {
            const found = there.get(ids[r.ref]);
            there.delete(ids[r.ref]);
            if (!found) problems.push(`${calledIn(def, r, file)} didn't arrive.`);
            // A reference is a ref, as readFile checks; a day's rooms are looked up as text, as indexing reads anything (the casts).
            else if (differs(sansNumber(def, translated(def, r, (ref) => ids[/** @type {string} */ (ref)], (ref) => ids[/** @type {string} */ (ref)] ?? ref)), sansNumber(def, without(found, ['id'])))) problems.push(`${calledIn(def, r, file)} arrived, but isn't the same.`);
            else {
                counts[def.list]++;
                // FILE-21: a number the file held that is not the one the teacher has now (another teacher here held it) is said by name; one the file lacked is not a difference.
                const wasNumber = def.list === 'teachers' ? String(r['employeeNumber'] ?? '').trim() : '';
                const nowNumber = String(found['employeeNumber'] ?? '').trim();
                if (wasNumber && wasNumber !== nowNumber) {
                    const who = String(r.name ?? '').trim();
                    problems.push(`${who}'s ID number ${wasNumber} is already held here, so ${who} has ID number ${nowNumber}.`);
                }
            }
        }
        if (there.size) problems.push(`${there.size} more ${there.size === 1 ? 'record is' : 'records are'} there than in the file (${def.list}).`);
    }
    // FILE-4: dates edited in Salesforce that couldn't be read, and a block left with none, left out when the file was read.
    problems.push(...(file.leftOut ?? []));
    // Received here when the file was opened, so "tomorrow" in one now counts from that day.
    return { counts, problems, unread: file.records.requests.filter((r) => r.status === 'new').length };
}

// ---------- what a screen asks for ----------

/**
 * A file saved or opened as a screen asked (`asked`: { do: 'save', id } or { do: 'open', file, name }),
 * telling `show` how it goes: { doing: 'save' or 'open', done, total } while it does, then
 * { did: 'save', file } or { did: 'open', location, name, report }, or { did, error } in plain words.
 * Never throws. `at`: { location, words, savedAt, others }, of the location shown (null when there is none yet,
 * when only an open is asked). `wordsOf(e)`: what a failure says.
 * @param {Adapter} adapter
 * @param {{ do: 'save', id: string } | { do: 'open', file: KvellFile, name: string }} asked
 * @param {{ location: Id | null, words?: CenterWords, savedAt: string, others?: readonly string[] }} at
 * @param {(work: Work) => void} show
 * @param {(e: unknown) => string} wordsOf
 * @returns {Promise<void>}
 */
export async function fileWork(adapter, asked, at, show, wordsOf) {
    const did = asked.do;
    /** @type {Progress} */
    const progress = (done, total) => show({ doing: did, done, total });
    progress(0, 0);
    try {
        if (did === 'save') {
            // A save is asked only with a location shown (the cast).
            show({ did, file: await saveFile(adapter, /** @type {Id} */ (at.location), { id: asked.id, savedAt: at.savedAt }, progress) });
            return;
        }
        const answer = await openFile(adapter, asked.file, { name: asked.name, words: at.words, from: at.location, others: at.others }, progress);
        show(answer.ok ? { did, location: answer.location, name: answer.name, report: answer.report } : { did, error: answer.message });
    } catch (e) {
        show({ did, error: e instanceof FileError ? e.message : wordsOf(e) });
    }
}
