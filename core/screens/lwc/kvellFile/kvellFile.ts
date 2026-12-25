import { word, Word, aWord, wordsFor } from 'c/kvellWords';
import { sheetOf } from 'c/kvellKinds';
import { toCenterData, toRecordFields } from 'c/kvellRecords';
import { isEmail, lengthOf } from 'c/kvellFieldErrors';
import type { Id, Records } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';

/** a list of records in a file (LISTS) */
export type ListName = 'ageGroups' | 'rooms' | 'teachers' | 'requests' | 'usualBlocks' | 'absences' | 'programs' | 'programDays' | 'covers' | 'specialDays' | 'overrides' | 'messages' | 'messageTemplates' | 'calendarEvents' | 'dayChanges' | 'meetings';
/** a list Salesforce is asked for (READ) */
export type ReadName = 'centers' | 'idLast' | 'roomAgeGroups' | 'specialDayRooms' | 'changes' | Exclude<ListName, 'specialDays'> | 'specialDays';
/** a record's fields, as many as it has */
export type Fields = { [field: string]: unknown };
/** a record in a file: its name there (`ref`), text; its references, blank or a ref in the list each names; and each field the open writes as FIELD_LIMITS says (readFile). Typed `unknown` all the same: a file made by hand may hold any field, and the fields kept in the file and not written (`added`) aren't checked */
export type FileRecord = Fields & { ref: string, name?: unknown, label?: unknown, teacherId?: unknown, roomId?: unknown, date?: unknown, added?: unknown, replacesId?: unknown, status?: unknown, child?: unknown };
/** a file's records, list by list: readFile checks each list is records with refs, and the words are text */
export type FileRecords = { center: Fields, words?: unknown } & Record<ListName, FileRecord[]>;
/** how many records each list holds */
export type Counts = Partial<Record<string, number>>;
/** a file read: readFile checks `id` is text of 8 to 32 letters and digits, and answers `location` as the center's name, checked to be text; `savedAt` isn't checked. `leftOut`: what couldn't be read and was left out, said in plain words (dates edited in Salesforce by hand) */
export type KvellFile = { kvellFile: number, id: string, savedAt?: unknown, location?: string, counts: Counts, records: FileRecords, history?: unknown[], leftOut?: string[] };
/** a file this Kvell just made (saveFile) */
export type MadeFile = KvellFile & { id: string, savedAt: string, location: string };
/** what an opened file came to */
export type Report = { counts: Counts, problems: string[], unread: number };
/** what fileWork shows: how it goes while it does, then what it did */
export type Work = { doing?: 'save' | 'open', done?: number, total?: number, did?: 'save' | 'open', file?: MadeFile, location?: string, name?: string, report?: Report, error?: string };
/** a Salesforce record, as the adapter reads it */
export type Row = { Id: Id, [field: string]: unknown };
/** a change in the history (Kvell_Change__c) */
export type ChangeRow = Row & { CreatedDate?: string, CreatedBy?: { Name?: string } | null, Label__c?: string | null, Area__c?: string | null, Action__c?: string | null, From_File__c?: string | null };
/** Salesforce's records, list by list */
export type Lists = Partial<Record<Exclude<ReadName, 'changes' | 'centers'>, Row[]>> & { centers?: (Row & { Name?: string })[], changes?: ChangeRow[] };
/** a record in the rules' shape, with Salesforce's id */
export type HeldRecord = Fields & { id: Id };
/** Salesforce's records as the file's lists */
export type Held = { center: Fields & { name?: string }, words: Fields } & Record<ListName, HeldRecord[]>;
/** the door's answer: each record made's id, by its ref */
export type DoorAnswer = { ok?: boolean, message?: string, ids: Record<string, Id> };
/** where records are read and saved */
export type Adapter = {
  part(location: Id, list: ReadName, after: Id | null): Promise<{ records: Row[], more: boolean }>,
  look(location: Id | null, since: string | null): Promise<{ now: string, entries: unknown[] }>,
  soFar(group: string): Promise<{ location: Id, refs: Record<string, Id> } | null>,
  apply(change: object): Promise<DoorAnswer | null | undefined>
};
export type ListDef = { list: ListName, kind: string, refs: Record<string, ListName>, many?: Record<string, ListName>, named: (words: CenterWords) => string, day?: string, since?: boolean };
export type Link = { kind: string, key: string, parent: string, child: string };
export type Entry = { ref: string, record: FileRecord };
export type Step = { def: ListDef, rows: Entry[], linked?: Link };
export type Progress = (done: number, total: number) => void;
/** a record as Salesforce's rules read it (SALESFORCE_RULES) */
export type RuleRecord = Fields & { start?: unknown, end?: unknown, openTime?: unknown, closeTime?: unknown, napStart?: unknown, napEnd?: unknown, childrenPerTeacher?: unknown, napChildrenPerTeacher?: unknown, childCount?: unknown, repeats?: unknown, dates?: unknown, kind?: unknown, roomId?: unknown, effectiveFrom?: unknown, effectiveUntil?: unknown, weekday?: unknown, ageGroupId?: unknown, staffNeeded?: unknown, place?: unknown, programId?: unknown, repeatUntil?: unknown, date?: unknown, closed?: unknown, usualStart?: unknown, usualEnd?: unknown, firstDay?: unknown, inactiveFrom?: unknown };
/** what a field in a file must be: a moment is a date and time, as Salesforce sends one; `none` is a field no Kvell file holds */
export type FieldKind = 'text' | 'email' | 'choice' | 'choices' | 'time' | 'date' | 'moment' | 'number' | 'yesNo' | 'weekday' | 'weekdays' | 'texts' | 'dates' | 'weeks' | 'weekMarks' | 'needs' | 'none';
/** a field the open writes: its kind; the most characters (a list's, joined as it is saved); the most digits of a whole number; the values a choice takes, in the rules' names */
export type FieldLimit = { kind: FieldKind, max?: number, digits?: number, of?: readonly string[] };

/**
 * The Kvell file (D138, docs/protocol/file.md): everything one location holds, in one file that
 * belongs to no vendor, so a center can keep a backup or move between Kvells. This module makes the
 * file, reads one, brings one in as a new location, and checks that what arrived is what the file
 * says. Plain TypeScript with no Salesforce import: where records are read and saved is an adapter:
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
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 * A file is typed only as far as readFile checks it (a file that isn't Kvell's may hold anything):
 */

export const VERSION = 1;
const UNKNOWN_SHEET_IN_FILE = 'That file has a department sheet this Kvell doesn\'t know. Please update this Kvell first.';
const AT_ONCE = 200; // the most records one save brings in, as KvellDoor.FILL_LIMIT
const CHARACTERS_AT_ONCE = 300000; // and the most text
const REASON_MAX = 80; // an absence's reason (Reason__c), and so each of the center's absence reasons

/** What Salesforce is asked for, list by list (KvellFile.readPart). */
const READ: ReadName[] = [
    'centers', 'idLast', 'ageGroups', 'rooms', 'roomAgeGroups', 'teachers', 'requests', 'usualBlocks', 'absences', 'programs', 'programDays',
    'covers', 'specialDays', 'specialDayRooms', 'overrides', 'messages', 'messageTemplates', 'calendarEvents', 'dayChanges', 'meetings', 'changes'
];

/** A word with "a" or "an" before it, to begin a sentence: "An age group". */
const One: (key: string, words: CenterWords) => string = (key, words) => aWord(key, words).replace(/^a/, 'A');

/**
 * Each list of records in a file, in the order they are brought in, so a record's references are
 * always there first: its kind (kvellRecords), and which of its fields name a record of which list,
 * and what one is called.
 */
export const LISTS: ListDef[] = [
    { list: 'ageGroups', kind: 'ageGroup', refs: {}, named: (w) => One('ageGroup', w) },
    { list: 'rooms', kind: 'room', refs: {}, many: { ageGroupIds: 'ageGroups' }, named: (w) => One('room', w) },
    { list: 'teachers', kind: 'teacher', refs: {}, named: (w) => One('teacher', w) },
    { list: 'requests', kind: 'request', refs: { teacherId: 'teachers', replacesId: 'requests' }, named: () => 'A time-off request' },
    { list: 'usualBlocks', kind: 'usualBlock', refs: { teacherId: 'teachers', roomId: 'rooms' }, named: (w) => `${One('usualSchedule', w)} block` },
    { list: 'absences', kind: 'absence', refs: { teacherId: 'teachers', requestId: 'requests' }, named: (w) => One('absence', w) },
    { list: 'programs', kind: 'program', refs: { roomId: 'rooms', ageGroupId: 'ageGroups' }, named: (w) => One('program', w) },
    { list: 'programDays', kind: 'programDay', refs: { programId: 'programs' }, named: (w) => `${One('program', w)}'s day` },
    // R38 (D163): a stand-in's cover names the absent teacher whose place it takes.
    { list: 'covers', kind: 'cover', refs: { teacherId: 'teachers', roomId: 'rooms', programId: 'programs', standsInFor: 'teachers' }, named: (w) => One('cover', w) },
    { list: 'specialDays', kind: 'specialDay', refs: {}, many: { roomIds: 'rooms' }, named: () => 'A special day' },
    { list: 'overrides', kind: 'override', refs: { roomId: 'rooms' }, named: (w) => `${One('room', w)} marked fine` },
    { list: 'messages', kind: 'message', refs: { teacherId: 'teachers' }, day: 'before', named: (w) => One('message', w) },
    { list: 'messageTemplates', kind: 'messageTemplate', refs: {}, named: (w) => `${Word('message', w)} wording` },
    // SETUP-155 (D158): a file saved before Kvell kept these has none, and opens as one with none.
    { list: 'calendarEvents', kind: 'calendarEvent', refs: {}, named: (w) => `An event of the ${word('school', w)} calendar`, since: true },
    // R43 (D195): a file saved before Kvell kept one-day changes to breaks has none.
    { list: 'dayChanges', kind: 'dayChange', refs: { teacherId: 'teachers' }, named: (w) => `A change to one day's ${word('break', w)}`, since: true },
    // R44 (D195): a file saved before Kvell kept meetings has none.
    { list: 'meetings', kind: 'meeting', refs: { teacherId: 'teachers' }, named: (w) => `Someone in ${aWord('meeting', w)}`, since: true }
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
 */
export const FIELD_LIMITS: Record<'center' | ListName, Record<string, FieldLimit>> = (() => {
    const text = (max: number) => ({ kind: 'text' as const, max });
    const whole = (digits: number) => ({ kind: 'number' as const, digits });
    const choice = (of: readonly string[]) => ({ kind: 'choice' as const, of });
    const TIME = { kind: 'time' as const };
    const DATE = { kind: 'date' as const };
    const YES_NO = { kind: 'yesNo' as const };
    const NAME = text(80); // every record's name
    const LONG = text(32768);
    const CHANNELS = ['email', 'outlook', 'vonage', 'teams', 'copy'];
    return {
        center: {
            name: NAME, sheet: text(40), openTime: TIME, closeTime: TIME, openWeekdays: { kind: 'weekdays' }, timeZone: text(60),
            absenceReasons: { kind: 'texts', max: 32768 }, channels: { kind: 'choices', of: CHANNELS }, defaultChannel: choice(CHANNELS),
            setupDone: { kind: 'texts', max: 255 }, draftsOff: YES_NO, tellRoom: YES_NO, cycleWeeks: whole(1), weekMarks: { kind: 'weekMarks', max: 32768 },
            noticeHours: whole(4), formWords: text(255), noteRoomOut: YES_NO, centerContact: text(255), tellTeacher: YES_NO, teachersEmail: YES_NO, formOff: YES_NO,
            payrollHours: YES_NO, payPeriod: choice(['weekly', 'twoWeeks', 'twiceMonthly', 'monthly']), payPeriodFrom: DATE, breaksInTotals: YES_NO, lastIdNumber: whole(15)
        },
        ageGroups: { name: NAME, childrenPerTeacher: whole(3), napChildrenPerTeacher: whole(3) },
        rooms: { name: NAME, displayOrder: whole(4), active: YES_NO, childCount: whole(4), napStart: TIME, napEnd: TIME, openTime: TIME, closeTime: TIME, needs: { kind: 'needs', max: 32768 } },
        teachers: {
            name: NAME, role: choice(['lead', 'assistant', 'float', 'substitute', 'admin']), active: YES_NO, firstDay: DATE, inactiveFrom: DATE, qualifiedLead: YES_NO,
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

const isDate: (v: unknown) => boolean = (v) => {
    if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
    const d = new Date(`${v}T00:00:00Z`);
    // A month or day out of range ("2026-13-01") is no time at all, or another day ("2026-02-30").
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};
const isWeekday: (v: unknown) => boolean = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7; // Monday is 1 (docs/data.md)
const isTime: (v: unknown) => boolean = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
/**
 * A date and time as Salesforce sends one, or this computer's door: "2026-12-07T10:00:00.000+0000" or "…Z",
 * its offset from UTC a real one (at most 14 hours either way).
 */
const isMoment: (v: unknown) => boolean = (v) => {
    const m = typeof v === 'string' ? /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d):[0-5]\d(\.\d{1,3})?(?:Z|[+-](\d\d):?([0-5]\d))$/.exec(v) : null;
    const offset = m?.[4] === undefined ? 0 : Number(m[4]) * 60 + Number(m[5]);
    return Boolean(m) && isDate(m?.[1]) && isTime(m?.[2]) && offset <= 14 * 60;
};
/**
 * A text's length as Salesforce counts it: an emoji as two (an 80-character name holds 40 emoji,
 * confirmed on the org).
 */
const joined: (list: unknown[]) => number = (list) => lengthOf(list.join(',')); // as saved: one character between each
function fitsLimit(v: unknown, { kind, max = Infinity, digits = 0, of = [] }: FieldLimit): boolean {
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
    // R64: a room's need lines, or the text that couldn't be read as them, as saved.
    if (kind === 'needs') return (typeof v === 'string' || Array.isArray(v)) && lengthOf(typeof v === 'string' ? v : JSON.stringify(v)) <= max;
    return false;
}
const fits: (record: Fields, limits: Record<string, FieldLimit>) => boolean = (record, limits) => Object.entries(limits).every(([key, limit]) => isBlank(record[key]) || fitsLimit(record[key], limit));

/**
 * FILE-4: a list of dates with the entries that aren't dates left out, and how many were. A skipped date
 * or a block's chosen date can be edited straight in Salesforce, so a real file may hold one Kvell can't read.
 */
function undated(record: FileRecord, key: string): number {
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
 */
const emptyAsSaved: (v: unknown) => boolean = (v) => isBlank(v) || (typeof v === 'string' && [...v].every((c) => c.charCodeAt(0) <= 32));
/**
 * a time not on five minutes, as Salesforce's On_Five_Minutes rules: a blank one is on
 */
const offFive: (v: unknown) => boolean = (v) => !emptyAsSaved(v) && Number(String(v).slice(3)) % 5 !== 0;
/**
 * both times there and the end not after the start
 */
const notAfter: (start: unknown, end: unknown) => boolean = (start, end) => !emptyAsSaved(start) && !emptyAsSaved(end) && String(end) <= String(start);
/**
 * one there and not the other
 */
const oneOf: (a: unknown, b: unknown) => boolean = (a, b) => emptyAsSaved(a) !== emptyAsSaved(b);

/**
 * FILE-4 (rust-plan follow-up 11): what Salesforce itself asks of a record the open writes, list by
 * list, so a file breaking it is refused before anything is saved, the same on every part, rather than
 * stopping part way on Salesforce (and coming in as it is everywhere else). `needs`: the fields it
 * requires, the record it hangs off among them; `rules`: each of its validation rules, by the rule's
 * own name, true when a record breaks it. kvellFile.test.js checks both against Salesforce's objects,
 * and the cases in docs/data.md ("What Salesforce requires") say them in words.
 */
export const SALESFORCE_RULES: Partial<Record<'center' | ListName, { needs?: string[], rules?: Record<string, (r: RuleRecord) => boolean> }>> = {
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
    teachers: {
        needs: ['role'],
        rules: { First_Day_Before_Inactive: (r) => !emptyAsSaved(r.firstDay) && !emptyAsSaved(r.inactiveFrom) && String(r.inactiveFrom) <= String(r.firstDay) }
    },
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

function breaksSalesforce(list: 'center' | ListName, record: Fields): boolean {
    const { needs = [], rules = {} } = SALESFORCE_RULES[list] ?? {};
    return needs.some((field) => emptyAsSaved(record[field])) || Object.values(rules).some((breaks) => breaks(record));
}

/**
 * FILE-4: the center's absence reasons with any longer than an absence's reason holds (80 characters,
 * as Salesforce counts them) left out, and how many were. The list can be edited straight in Salesforce,
 * which keeps it whole, but no absence could then be saved with that reason.
 */
function overlong(center: FileRecord): number {
    const list = center['absenceReasons'];
    if (!Array.isArray(list)) return 0;
    const kept = list.filter((reason) => lengthOf(String(reason)) <= REASON_MAX);
    center['absenceReasons'] = kept;
    return list.length - kept.length;
}

export class FileError extends Error {}

const GONE = 'gone'; // a room or program removed since

/** The words to say about a file or a location, from its own words (KIND-3); what is kept is always its own alone (KIND-4). */
const saying: (records: { center: Fields, words?: unknown }) => CenterWords = ({ center, words }) => wordsFor(words as CenterWords, sheetOf(center));

const isBlank: (v: unknown) => boolean = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
const full: (record: Fields) => Fields = (record) => Object.fromEntries(Object.entries(record).filter(([, v]) => !isBlank(v)));
const without: (record: Fields, keys: readonly string[]) => Fields = (record, keys) => Object.fromEntries(Object.entries(record).filter(([k]) => !keys.includes(k)));

// ---------- saving a file ----------

/** Everything at `location` as a file (FILE-1). Saved again when something changed meanwhile (FILE-2). */
export async function saveFile(adapter: Adapter, location: Id, { id, savedAt }: { id: string, savedAt: string }, progress: Progress = () => {}): Promise<MadeFile> {
    for (let again = 0; again < 2; again++) {
        const { now } = await adapter.look(location, null);
        const lists: Lists = {};
        for (const [i, list] of READ.entries()) {
            progress(i, READ.length);
            lists[list] = await readList(adapter, location, list);
        }
        const { entries } = await adapter.look(location, now);
        if (!entries.length) return fileOf(lists, { id, savedAt });
    }
    throw new FileError('Something changed here while the file was being made. Please try again.');
}

async function readList(adapter: Adapter, location: Id, list: ReadName): Promise<Row[]> {
    const records = [];
    let more = true;
    while (more) {
        const part = await adapter.part(location, list, records.at(-1)?.Id ?? null);
        records.push(...part.records);
        more = part.more;
    }
    return records;
}

/** Salesforce's records, every list whole, as a file. */
export function fileOf(lists: Lists, { id, savedAt }: { id: string, savedAt: string }): MadeFile {
    const data = held(lists);
    const words = saying(data);
    const refs = new Map(); // a record's id -> its name in the file
    for (const { list } of LISTS) data[list].forEach((r, i) => refs.set(r.id, `${list}-${i + 1}`));
    const named: (value: unknown, what: string) => unknown = (value, what) => {
        if (isBlank(value)) return value;
        if (!refs.has(value)) throw new FileError(`The file couldn't be made: ${what.charAt(0).toLowerCase()}${what.slice(1)} names something that isn't here.`);
        return refs.get(value);
    };
    // Its lists are each set just below (the cast).
    const records = { center: data.center, words: data.words } as FileRecords;
    // Every record's id was given its ref just above (the cast).
    for (const def of LISTS) records[def.list] = data[def.list].map((r) => (full({ ...translated(def, r, (v) => named(v, def.named(words)), (v) => refs.get(v) ?? GONE), ref: refs.get(r.id) }) as FileRecord));
    const counts = Object.fromEntries(LISTS.map(({ list }) => [list, records[list].length]));
    const history = (lists.changes ?? []).map((c) =>
        full({ at: c.CreatedDate, by: c.CreatedBy?.Name, label: c.Label__c, area: c.Area__c, action: c.Action__c, from: c.From_File__c })
    );
    return { kvellFile: VERSION, id, savedAt, location: data.center.name ?? '', counts, records, history };
}

/** Salesforce's records as the file's lists, with Salesforce's ids. */
function held(lists: Lists): Held {
    // toCenterData gives the center (its special days among it), its words and every other list, each
    // record with its id (CenterData); here each is held as plain fields, as a file writes them (the cast).
    const data = toCenterData(lists) as { center: Fields & { specialDays: HeldRecord[] }, ownWords: Fields } & Record<Exclude<ListName, 'specialDays'>, HeldRecord[]>;
    // Its lists are each set just below (the cast).
    const out = { center: full(without(data.center, NOT_THE_CENTERS)), words: data.ownWords } as Held;
    for (const { list } of LISTS) out[list] = list === 'specialDays' ? data.center.specialDays : data[list];
    // A request's reason is the field as it is; `kind` is the same one read another way. Who edited a message is a vendor's id.
    // Taking out another field keeps each record's id (the casts, these three lines).
    out.requests = out.requests.map((r) => without(r, ['kind'])) as HeldRecord[];
    out.messages = out.messages.map((m) => without(m, ['editedBy'])) as HeldRecord[];
    out.overrides = out.overrides.map((o) => without(o, ['byId'])) as HeldRecord[];
    return out;
}

/** A record with every reference given through `name`, and no id of its own. */
function translated({ refs, many = {}, day }: ListDef, record: Fields, name: (ref: unknown) => unknown, loosely: (ref: unknown) => unknown): Fields {
    const out = without(record, ['id', 'ref']);
    for (const key of Object.keys(refs)) if (!isBlank(out[key])) out[key] = name(out[key]);
    // A link's field, not blank, is a list: Salesforce's, or a file's as readFile checks (the cast).
    for (const key of Object.keys(many)) if (!isBlank(out[key])) out[key] = (out[key] as unknown[]).map(name);
    if (day && out[day]) out[day] = dayTranslated(out[day], loosely);
    return out;
}

/**
 * The teacher's day as it was when a message began (MSG-2) names rooms and programs, which may have been removed since;
 * a room message's (MSG-501) also names who was covering there.
 */
function dayTranslated(text: unknown, name: (ref: unknown) => unknown): string {
    try {
        // A teacher's day as its message began, its pieces each with a room or rooms; JSON.parse reads
        // anything as text, and what isn't such a list throws and is caught below (the casts).
        return JSON.stringify((JSON.parse(text as string) as { roomId?: unknown, roomIds?: unknown[], teacherId?: unknown }[]).map((s) => ({
            ...s, ...(s.roomId ? { roomId: name(s.roomId) } : {}), ...(s.roomIds ? { roomIds: s.roomIds.map(name) } : {}), ...(s.teacherId ? { teacherId: name(s.teacherId) } : {})
        })));
    } catch {
        return ''; // not one Kvell can read: it would count as an empty day there, too
    }
}

// ---------- reading a file ----------

/** The text of a file, read and checked whole before anything is saved (FILE-4). Throws FileError in plain words. */
export function readFile(text: string): KvellFile {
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
    // KIND-9: never opened as early childhood's when it names a sheet this Kvell doesn't know.
    try {
        sheetOf(center);
    } catch {
        throw new FileError(UNKNOWN_SHEET_IN_FILE);
    }
    const reasonsOut = overlong(center);
    // FILE-1, FILE-7: what is the copy's own (its id, Kvell's email address) is never brought in, even from a file made by hand.
    records.center = without(center, NOT_THE_CENTERS);
    // The center's words: each renamed word as text (DATA-27).
    const { words: ownWords } = records;
    if (!isBlank(ownWords) && (typeof ownWords !== 'object' || Array.isArray(ownWords) || !Object.values(ownWords).every((w) => typeof w === 'string') || JSON.stringify(ownWords).length > 32768)) throw damaged();
    const lists = new Map();
    // Every name once in the whole file, as records are found by name when it opens: never one every
    // object has (constructor), the center's own, or one with a colon, as a link between two is named.
    const names = new Set(['center']);
    let skipped = 0;
    let chosen = 0;
    /**
     * a block on chosen dates none of which could be read
     */
    const undatedBlocks: Set<FileRecord> = new Set();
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
                if (lost && r.repeats === 'dates' && !(r.dates as unknown[]).length) undatedBlocks.add(r);
                else if (r.repeats === 'dates') chosen += lost;
            }
            if (list === 'specialDays' || list === 'programDays') skipped += undated(r, 'skippedDates');
        }
        if (rows.some((r) => !fits(r, FIELD_LIMITS[list]))) throw damaged();
    }
    for (const { list, refs, many = {} } of LISTS) {
        const known: (target: ListName, value: unknown) => boolean = (target, value) => isBlank(value) || lists.get(target).has(value);
        for (const r of records[list]) {
            if (Object.entries(refs).some(([key, target]) => !known(target, r[key]))) throw damaged();
            // A link names a record each time: no blank among them.
            if (Object.entries(many).some(([key, target]) => !isBlank(r[key]) && !(Array.isArray(r[key]) && r[key].every((v) => !isBlank(v) && known(target, v))))) throw damaged();
        }
    }
    layersOf(records.requests);
    const nameOf: (ref: unknown, list: 'teachers' | 'rooms') => string = (ref, list) => String(records[list].find((x: FileRecord) => x.ref === ref)?.name ?? '').trim();
    const words = saying(records);
    const blocksLeftOut = [...undatedBlocks].map((b) => {
        const teacher = nameOf(b.teacherId, 'teachers');
        const room = nameOf(b.roomId, 'rooms');
        return `${One('usualSchedule', words)} block${teacher ? ` for ${teacher}` : ''}${room ? ` in ${room}` : ''} was left out, as none of its chosen dates could be read.`;
    });
    records.usualBlocks = records.usualBlocks.filter((b: FileRecord) => !undatedBlocks.has(b));
    // What Salesforce requires, and its own rules, once what is left out has been (a block on chosen dates with none).
    if (LISTS.some(({ list }) => records[list].some((r: FileRecord) => breaksSalesforce(list, r)))) throw damaged();
    // FILE-11 (D163): a usual block's first date, kept by an older Kvell for a block every 2, 3 or 4 weeks, is
    // kept no longer; the block itself comes in as it was (its repeat too), shown for the admin to change.
    records.usualBlocks = records.usualBlocks.map((b: Fields) => without(b, ['firstDate']));
    const said: (n: number, one: string, many: string) => string = (n, one, many) => (n === 1 ? `1 ${one} couldn't be read and was left out.` : `${n} ${many} couldn't be read and were left out.`);
    // At the source a block with a date it can't read never applies; here its good dates do, so the line says so.
    const leftOut = [
        ...(skipped ? [said(skipped, 'skipped date', 'skipped dates')] : []),
        ...(chosen === 1 ? [`1 chosen date of ${aWord('usualSchedule', words)} block couldn't be read and was left out; the rest of that block's dates now apply.`] : []),
        ...(chosen > 1 ? [`${chosen} chosen dates of ${word('usualSchedule', words)} blocks couldn't be read and were left out; the rest of those blocks' dates now apply.`] : []),
        ...blocksLeftOut,
        ...(reasonsOut === 1 ? [`1 absence reason was longer than an absence holds (${REASON_MAX} characters) and was left out.`] : []),
        ...(reasonsOut > 1 ? [`${reasonsOut} absence reasons were longer than an absence holds (${REASON_MAX} characters) and were left out.`] : [])
    ];
    return { ...file, location: center.name, history: Array.isArray(file.history) ? file.history : [], ...(leftOut.length ? { leftOut } : {}) };
}

/** What a file's records are called in the history: never an absence's reason or a message's text (D25). */
function nameIn({ list, named }: ListDef, r: FileRecord, words: CenterWords): string {
    const kind = named(words);
    // A name or label is text or blank, as readFile checks (the casts, both lines).
    if (['ageGroups', 'rooms', 'teachers', 'programs', 'messageTemplates'].includes(list)) return (r.name as string | null | undefined)?.trim() || kind;
    return list === 'specialDays' ? (r.label as string | null | undefined)?.trim() || kind : kind;
}

/** The same, said to the admin so it can be found: "A cover for Ana Example on December 7". Never a reason. */
function calledIn(def: ListDef, r: FileRecord, file: KvellFile, words: CenterWords): string {
    const named = nameIn(def, r, words);
    const whose = r.teacherId ? file.records.teachers.find((t) => t.ref === r.teacherId)?.name : r.roomId && file.records.rooms.find((x) => x.ref === r.roomId)?.name;
    // RegExp's test reads anything as text, so the cast changes nothing.
    const day = /^\d{4}-\d\d-\d\d$/.test((r.date ?? '') as string) ? new Date(`${r.date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
    return `${named}${whose ? ` for ${whose}` : ''}${day ? ` on ${day}` : ''}`;
}

// ---------- opening a file ----------

/**
 * Brings a file in as a new location (FILE-5), part by part, then reads it all back and compares
 * (FILE-6). Answers { ok: true, location, report } or { ok: false, message, location }. Called again
 * with the same file after a failure, it goes on from where it stopped (FILE-8), under the name it has there.
 * `from`: the location shown, or null when there is none yet. `others`: the names of those there are.
 */
export async function openFile(adapter: Adapter, file: KvellFile, { name, words = {}, from = null, others = [] }: { name: string, words?: CenterWords, from?: Id | null, others?: readonly string[] }, progress: Progress = () => {}): Promise<{ ok: true, location: Id, name: string, report: Report } | { ok: false, message?: string, location: Id | null }> {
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
        location = (answer.ids as { center: Id }).center;
    }
    const steps = stepsOf(file);
    const itsWords = saying(file.records); // the file's own: `words` are the location's it is opened from
    let done = 0;
    progress(0, steps.length);
    for (const { def, rows, linked } of steps) {
        const left = rows.filter(({ ref }) => !(ref in ids));
        if (left.length) {
            const { apiName } = toRecordFields(linked?.kind ?? def.kind, {});
            const records = left.map(({ ref, record }) => ({ ref, name: nameIn(def, record, itsWords), called: calledIn(def, record, file, itsWords), fields: linked ? linkFields(linked, record, ids) : fieldsIn(def, record, ids) }));
            const label = `${records.length === 1 ? '1 record' : `${records.length} records`} from a Kvell file`;
            const answer = await adapter.apply({ ...base, label, location, steps: [{ op: 'fill', o: apiName, records }] });
            if (!answer?.ok) return { ok: false, message: answer?.message, location };
            Object.assign(ids, answer.ids);
        }
        progress(++done, steps.length);
    }
    const lists: Lists = {};
    for (const list of READ.filter((l) => l !== 'changes')) lists[list] = await readList(adapter, location, list);
    // Every list but the changes was just read, the location's own center among them (the cast).
    const called = begun ? (lists.centers as (Row & { Name: string })[])[0].Name : name;
    return { ok: true, location, name: called, report: compared(file, lists, ids, called) };
}

const LINKS: Record<string, Link> = {
    rooms: { kind: 'roomAgeGroup', key: 'ageGroupIds', parent: 'roomId', child: 'ageGroupId' },
    specialDays: { kind: 'specialDayRoom', key: 'roomIds', parent: 'specialDayId', child: 'roomId' }
};

/** The saves a file takes, in order: [{ def, rows: [{ ref, record }], linked? }]. */
function stepsOf(file: KvellFile): Step[] {
    const steps = [];
    for (const def of LISTS) {
        // FILE-21: the teachers who hold a number come first, so one the file holds is never displaced by a number made for another (DATA-66).
        const held = (r: FileRecord) => String(r['employeeNumber'] ?? '').trim() !== '';
        const rows = def.list === 'teachers' ? [...file.records[def.list].filter(held), ...file.records[def.list].filter((r) => !held(r))] : file.records[def.list];
        for (const layer of def.list === 'requests' ? layersOf(rows) : [rows]) {
            for (const part of inParts(layer.map((record) => ({ ref: record.ref, record })))) steps.push({ def, rows: part });
        }
        const linked = LINKS[def.list];
        if (!linked) continue;
        // A link's field is a list, as readFile checks (the cast).
        const pairs = rows.flatMap((r) => [...new Set((r[linked.key] ?? []) as unknown[])].map((child) => ({ ref: `${r.ref}:${child}`, record: { ...r, child } })));
        for (const part of inParts(pairs)) steps.push({ def, rows: part, linked });
    }
    return steps;
}

/** Requests in layers: each after the one it changes (LEAVE-26). One that changes itself, round and round, can't be. */
function layersOf(requests: FileRecord[]): FileRecord[][] {
    const layers = [];
    let left = [...requests].sort((a, b) => String(a.added ?? '').localeCompare(String(b.added ?? '')));
    while (left.length) {
        const waiting = new Set(left.map((r) => r.ref));
        // What a request changes is blank or a request's ref, as readFile checks; a blank is no ref, so
        // has answers false (the casts, here and below).
        const layer = left.filter((r) => !waiting.has(r.replacesId as string));
        if (!layer.length) throw new FileError('That Kvell file is damaged. Please save a new one.');
        layers.push(layer);
        left = left.filter((r) => waiting.has(r.replacesId as string));
    }
    return layers;
}

function inParts(rows: Entry[]): Entry[][] {
    const parts: Entry[][] = [];
    let size = 0;
    for (const row of rows) {
        const length = JSON.stringify(row.record).length;
        // There is a last part: there are parts, just checked (the cast).
        if (!parts.length || (parts.at(-1) as Entry[]).length >= AT_ONCE || size + length > CHARACTERS_AT_ONCE) {
            parts.push([]);
            size = 0;
        }
        // There is a last part: one was pushed just above when there were none (the cast).
        (parts.at(-1) as Entry[]).push(row);
        size += length;
    }
    return parts;
}

function fieldsIn(def: ListDef, record: FileRecord, ids: Record<string, Id>): Fields {
    // A reference is a ref, as readFile checks, and a blank one never reaches here (translated); so is
    // each of a link list's entries, never blank. A day's rooms are looked up as text, as indexing
    // reads anything (the casts).
    const { sentAt, ...rest } = full(without(translated(def, record, (ref) => ids[(ref as string)], (ref) => ids[(ref as string)] ?? ref), [...KEPT_IN_FILE]));
    const { fields } = toRecordFields(def.kind, rest);
    return sentAt ? { ...fields, Sent_At__c: sentAt } : fields;
}

function linkFields({ kind, parent, child }: Link, record: FileRecord, ids: Record<string, Id>): Fields {
    // A link's child is a ref of the right list, never blank, as readFile checks (the casts, both lines).
    const { fields } = toRecordFields(kind, { [parent]: ids[record.ref], [child]: ids[(record.child as string)] });
    return { ...fields, Unique_Key__c: `${ids[record.ref]}:${ids[(record.child as string)]}` }; // DATA-8
}

// ---------- the check that it all arrived (FILE-6) ----------

const plain: (v: unknown) => string = (v) => {
    if (typeof v === 'string') return v.replace(/\r\n/g, '\n').trim();
    if (Array.isArray(v)) return JSON.stringify([...new Set(v.map(plain))].sort());
    if (v && typeof v === 'object') return JSON.stringify(Object.entries(v).filter(([, x]) => !isBlank(x)).sort(([a], [b]) => a.localeCompare(b)));
    return String(v);
};
// Date.parse reads anything as text, so the cast changes nothing.
const when: (v: unknown) => number = (v) => Math.floor(Date.parse(v as string) / 1000); // Salesforce keeps whole seconds
const same: (key: string, a: unknown, b: unknown) => boolean = (key, a, b) => (isBlank(a) && isBlank(b)) || a === b || (key === 'sentAt' ? when(a) === when(b) : !isBlank(a) && !isBlank(b) && plain(a) === plain(b));
/** A tick that isn't there is one not made. */
const differs: (a: Fields, b: Fields) => boolean = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].some((k) => !KEPT_IN_FILE.has(k) && !same(k, a[k] === false ? null : a[k], b[k] === false ? null : b[k]));

/** A teacher without its ID number (the door makes one for a teacher whose file has none, and a new one where the file's is held here; FILE-21), any other record as it is. */
const sansNumber = (def: ListDef, record: Fields): Fields => (def.list === 'teachers' ? without(record, ['employeeNumber']) : record);

/** What the file says against what is there: { counts: { rooms: 30, … }, problems: ['…'] }, no problems when everything arrived. */
export function compared(file: KvellFile, lists: Lists, ids: Record<string, Id>, name: string): Report {
    const data = held(lists);
    const problems = [];
    const words = saying(file.records);
    const center = word('center', words);
    // FILE-21: the center's last ID number is the keeper's own bookkeeping (opening makes it grow), never a difference.
    if (differs(without({ ...file.records.center, name }, ['lastIdNumber']), without(data.center, ['lastIdNumber']))) problems.push(`The ${center}'s details aren't the same.`);
    // A file's words are blank or words, each as text, as readFile checks (the cast).
    if (differs((file.records.words ?? {}) as Fields, data.words)) problems.push(`The ${center}'s words aren't the same.`);
    const counts: Record<string, number> = {};
    for (const def of LISTS) {
        const there = new Map(data[def.list].map((r) => [r.id, r]));
        counts[def.list] = 0;
        for (const r of file.records[def.list]) {
            const found = there.get(ids[r.ref]);
            there.delete(ids[r.ref]);
            if (!found) problems.push(`${calledIn(def, r, file, words)} didn't arrive.`);
            // A reference is a ref, as readFile checks; a day's rooms are looked up as text, as indexing reads anything (the casts).
            else if (differs(sansNumber(def, translated(def, r, (ref) => ids[(ref as string)], (ref) => ids[(ref as string)] ?? ref)), sansNumber(def, without(found, ['id'])))) problems.push(`${calledIn(def, r, file, words)} arrived, but isn't the same.`);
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
 */
export async function fileWork(adapter: Adapter, asked: { do: 'save', id: string } | { do: 'open', file: KvellFile, name: string }, at: { location: Id | null, words?: CenterWords, savedAt: string, others?: readonly string[] }, show: (work: Work) => void, wordsOf: (e: unknown) => string): Promise<void> {
    const did = asked.do;
    const progress: Progress = (done, total) => show({ doing: did, done, total });
    progress(0, 0);
    try {
        if (did === 'save') {
            // A save is asked only with a location shown (the cast).
            show({ did, file: await saveFile(adapter, at.location as Id, { id: asked.id, savedAt: at.savedAt }, progress) });
            return;
        }
        const answer = await openFile(adapter, asked.file, { name: asked.name, words: at.words, from: at.location, others: at.others }, progress);
        show(answer.ok ? { did, location: answer.location, name: answer.name, report: answer.report } : { did, error: answer.message });
    } catch (e) {
        show({ did, error: e instanceof FileError ? e.message : wordsOf(e) });
    }
}
