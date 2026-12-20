/**
 * What an import from a spreadsheet would do (docs/protocol/import.md, D24, D44, D94). Plain
 * JavaScript with no Salesforce import, so the Windows version can reuse it.
 *
 * planImport reads the sheets kvellSheets read (Age groups, Rooms, Teachers, Usual week, or a one-sheet
 * Roster of who is in which room, D153), matches
 * each row to what Kvell holds by name, and says per sheet what it will add, change and leave as it
 * is, with problems in words per row, and the questions it must ask rather than guess. Nothing is
 * removed: what the file leaves out stays, and a blank cell never clears what Kvell holds. The
 * answers given (by question id) are used for the rest of this import.
 *
 * phaseChanges and phaseOutcome turn the plan into saves, in order (age groups, rooms with their age
 * groups, teachers, usual blocks), each found again by name in the records reloaded after the one
 * before, since a new record's id is only known once it is saved.
 */
// @ts-check
import { word, Word } from 'c/kvellWords';
import { readTime as readAnyTime, readDate, clock, shortDate, splitDates, isDate } from 'c/kvellDateTime';
import { emailError, lengthOf } from 'c/kvellFieldErrors';
import { openWeekdays, blocksMeet, repeatLanding, activeOn, everyFewWeeks, cycleWeeks } from 'c/kvellRules';
/** @import { Records, Id, DateText, TimeText, AgeGroup, Room, Teacher, UsualBlock } from 'kvell/types' */
/** @import { Cell, Row, Sheet, Spreadsheet, WriteCell, WriteSheet } from 'c/kvellSheets' */
/** @import { CenterWords } from 'c/kvellWords' */
/** @import { AmOrPm } from 'c/kvellDateTime' */

/**
 * @typedef {'ageGroups' | 'rooms' | 'teachers' | 'usualWeek' | 'roster'} SheetKind a kind of sheet the import reads
 * @typedef {'ageGroups' | 'rooms' | 'teachers' | 'blocks'} Phase a phase of saving, in PHASES' order
 * @typedef {{ ageGroups: AgeGroup, rooms: Room, teachers: Teacher }} ListRecord what Kvell holds in each list a sheet of records fills
 * @typedef {{ value: string, label: string }} Choice one answer a question offers
 * @typedef {(id: string, text: string, choices: Choice[]) => string | undefined} Asker asks a question for a row: its answer, if given
 * @typedef {{ key: string, header: string, aliases: string[], required?: boolean, exact?: boolean, width?: number,
 *   inTemplate?: boolean, field?: string, read?: (cell: Cell, ask: Asker) => unknown, bad?: (text: string) => string,
 *   note?: boolean, said?: (was: unknown, now: unknown) => string, heldAs?: boolean, fresh?: unknown,
 *   needed?: (name: string) => string }} Column a sheet's column, and how it fills a record's field (sheetDefinitions)
 * @typedef {Column & { field: string, read: (cell: Cell, ask: Asker) => unknown, said: (was: unknown, now: unknown) => string }} FieldColumn
 *   a column that fills a record's field
 * @typedef {{ title: string, names: string[], columns: Column[], example?: WriteCell[], more?: WriteCell[][], inTemplate?: boolean }} SheetDef
 *   a kind of sheet: its title, the names it goes by, its columns and the template's example rows
 * @typedef {Record<SheetKind, SheetDef>} Defs every kind of sheet
 * @typedef {{ headerRow: number, map: Record<string, number>, score: number, headers?: Cell[], missing: Column[] }} Found
 *   a sheet's header row (0-based), each column's index by key, how well they are named, and the required columns it lacks
 * @typedef {Found & { kind: SheetKind }} Identified a sheet's kind and header row
 * @typedef {{ row?: number, text: string, record?: boolean }} Line a line of a section: a row's add, change, sameness or problem
 *   (a problem with no row is the sheet's)
 * @typedef {{ key: string, kind: SheetKind, title: string, file: string, sheet: string, adds: Line[], changes: Line[], same: Line[],
 *   problems: Line[], waiting: number[] }} Section what the import does with one sheet; `waiting`: its rows waiting on a question
 * @typedef {Identified & { section: Section, rows: Row[], date1904: boolean }} Source a sheet to read, with its kind and header row
 * @typedef {{ row: number, get: (key: string) => Cell, text: (key: string) => string, section: Section, date1904: boolean }} RowReader
 *   a filled row of a sheet: its number as the sheet shows it, and its cells by column key
 * @typedef {{ id: string, text: string, choices: Choice[], number?: boolean, given?: string, rows: number[],
 *   answer: string | number | undefined, section: string }} Question a question the import asks, and its answer once given
 * @typedef {{ id?: Id, name?: string }} Ref a record by its id, or by its name until it is saved
 * @typedef {{ file: string, sheet: string, row: number }} From where a step came from (IMPORT-15)
 * @typedef {{ id?: Id, name?: string, role?: string, qualifiedLead?: boolean, childrenPerTeacher?: number,
 *   napChildrenPerTeacher?: number | null, childCount?: number, displayOrder?: number, active?: boolean,
 *   napStart?: TimeText | null, napEnd?: TimeText | null, ageGroupIds?: Id[], teacherId?: Id, kind?: string,
 *   roomId?: Id | null, weekday?: number | null, start?: TimeText, end?: TimeText, effectiveFrom?: DateText,
 *   effectiveUntil?: DateText | null, repeats?: string, dates?: DateText[], [field: string]: unknown }} Fields
 *   a record's fields as a step saves them: a new record's, or a change's with its id
 * @typedef {{ repeats: string, dates?: DateText[], weeks?: number[] }} Repeat how a row repeats (IMPORT-37), and in which weeks of the cycle (IMPORT-43)
 * @typedef {{ teacher: Ref, kind: string, room: Ref | null, weekday: number | null, start: TimeText, end: TimeText,
 *   repeats?: string, dates?: DateText[], weeks?: number[] }} FileBlock a usual block as the file gives it (weekday null on chosen dates; weeks, IMPORT-43)
 * @typedef {{ row: number, from: From, record: Fields, groups?: Ref[] }} RecordStep a record to add or change (a room's with its age groups)
 * @typedef {{ row: number, from: From, block: FileBlock }} BlockStep a usual block to add
 * @typedef {{ row: number, from: From, block: UsualBlock }} EndStep a usual block Kvell holds, to end
 * @typedef {{ ageGroups: RecordStep[], rooms: RecordStep[], teachers: RecordStep[], blocks: BlockStep[], ends: EndStep[] }} Steps
 * @typedef {{ sections: Section[], ignored: { file: string, sheet: string }[], questions: Question[], steps: Steps,
 *   before: { ageGroups: Set<Id>, rooms: Set<Id>, teachers: Set<Id>, blocks: Set<Id> }, today: DateText, from: DateText,
 *   unread: { file: string, sheet: string, columns: string[] }[], unanswered: number, toSave: number,
 *   counts: { adds: number, changes: number, same: number, problems: number } }} Plan what an import would do (planImport)
 * @typedef {{ plan: Plan, data: Records, today: DateText, words: CenterWords, w: (key: string) => string,
 *   answers: Record<string, unknown>, defs: Defs,
 *   inFile: { teachers: Map<string, RowReader>, rooms: Map<string, RowReader>, ageGroups?: undefined },
 *   rosterRooms: Map<string, string>, roomAlias: Map<string, Ref>, rosterRoomRow: Map<string, RowReader>,
 *   groups: Map<string, Ref>, rooms: Map<string, Ref>, teachers: Map<string, Ref> }} Ctx
 *   one import's planning: what it reads, and what it has settled so far (`inFile`: each name's first row; none kept
 *   for age groups)
 * @typedef {{ r: RowReader, name: string, key: string, values: Record<string, unknown>, notes: string[], waiting: boolean,
 *   step?: { groups: Ref[] } }} PlanRow a row of a sheet of records, as planRecords reads it
 * @typedef {{ start?: TimeText, end?: TimeText }} Nap a room's nap window: both times, or neither
 * @typedef {PlanRow & { groupNames: string[], groupIds: Ref[], unknown: string[], groupsSaid: string, nap: Nap }} RoomRow
 *   a room's row, with what its own before and after read: its age groups (named, found, not found, in words) and nap
 * @typedef {Omit<RoomRow, 'nap'> & { nap: Nap | null }} RoomReading a room's row while after reads its nap (null: it can't)
 * @typedef {{ ageGroups: PlanRow, rooms: RoomRow, teachers: PlanRow }} ListRow each list's row
 * @typedef {{ ref: Ref, hours: { open: TimeText | null, close: TimeText | null }, skip?: undefined }} RoomAt
 *   the room a roster's row names, and its own hours (none: the center's)
 * @typedef {RoomAt | { skip: true, ref?: undefined, hours?: undefined }} RosterRoom the room a roster's row names, or left out
 * @typedef {{ r: RowReader, teacher: Ref, room: RoomAt, days: (number | null)[] | null, repeat: Repeat,
 *   daysFrom?: 'file' | 'kvell' | 'open', section: Section, row: number, roomSaid: string, week?: undefined }} RosterItem
 *   a roster's row to place; placeRoster gives it its section, row and room as written before comparing rows
 * @typedef {{ section: Section, row: number, teacher: Ref, roomSaid: string, week: true, daysFrom?: undefined }} WeekItem
 *   a usual-week row, as placeRoster compares it with a roster's
 * @typedef {RosterItem | WeekItem} Involved a row that could put a teacher in two places at once
 * @typedef {{ row: number, block: FileBlock, section: Section, name?: string, source: string }} Wanted
 *   a block the file gives a teacher: its row, and where its times came from ('file', 'kvell', 'room' or 'center')
 * @typedef {{ item: RosterItem, weekday: number | null, start: TimeText, end: TimeText, source: string, room: Ref,
 *   repeat: Repeat, entry?: undefined }} Candidate a roster's placement on one day
 * @typedef {{ item: WeekItem, weekday: number | null, start: TimeText, end: TimeText, source: string, room: Ref | null,
 *   repeat: FileBlock, entry: Wanted }} WeekPlacement a usual-week room block, compared with a roster's placements
 * @typedef {Candidate | WeekPlacement} Placement
 * @typedef {(r: RowReader, teacher: Ref, days: (number | null)[], kind: string, roomRef: Ref | null, times: TimeText[],
 *   source?: string, repeat?: Repeat) => void} Place puts a row's blocks in its teacher's week (planBlocks)
 * @typedef {{ type: 'saveRecord', kind: string, record: Fields, row: number, from: From, together?: Id, id?: undefined }
 *   | { type: 'removeRecord', kind: string, id: Id, row: number, from: From, together?: Id, record?: undefined }} Change
 *   a change a phase sends
 * @typedef {{ time: TimeText, ask?: undefined, bad?: undefined } | { ask: AmOrPm, time?: undefined, bad?: undefined }
 *   | { bad: true, time?: undefined, ask?: undefined }} CellTime a time from a cell, the two ways it can be read, or none
 */

/**
 * The kind of a sheet of records: what is special to it (planRecords).
 * @template {keyof ListRecord} L
 * @typedef {{ one: string, known?: Map<string, Ref>, facts: (record: ListRecord[L]) => string,
 *   repeatSaid?: (r: RowReader) => boolean, before?: (row: ListRow[L]) => boolean, after?: (row: ListRow[L]) => boolean,
 *   fresh?: (row: ListRow[L], record: Fields) => void, addSaid: (row: ListRow[L], record: Fields) => string,
 *   added?: (row: ListRow[L]) => void,
 *   changed?: (row: ListRow[L], held: ListRecord[L], changes: Fields, said: string[]) => { groups?: Ref[] } }} RecordKind
 */

/** @type {Phase[]} */
export const PHASES = ['ageGroups', 'rooms', 'teachers', 'blocks'];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const byName = new Intl.Collator('en', { numeric: true }).compare;

/**
 * Header and alias text, compared without case or punctuation.
 * @type {(s: unknown) => string}
 */
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/**
 * A record's name, compared without case or extra spaces.
 * @type {(s: unknown) => string}
 */
const nameKey = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
/** @type {(v: unknown) => string} */
const cellText = (v) => (v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v).trim());
/** @type {(s: unknown) => string} */
const quoted = (s) => `"${s}"`;

/**
 * ["a", "b", "c"] as "a, b and c".
 * @type {(list: readonly string[]) => string}
 */
const andList = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] ?? '');

/**
 * The sheets Kvell reads, in the center's words: their names, columns and the template's example row.
 *
 * A column that fills a record's field says how, so one row loop (planRecords) reads every sheet:
 * `field`; `read(cell, ask)`, the value, or null when it can't be read (`ask(id, text, choices)`
 * asks a question and gives its answer, if any); `bad(text)`, the problem when it can't be read
 * (the row is left out, or only the value when `note`); `said(was, now)`, a change in words;
 * `heldAs`, the value when Kvell holds none; `fresh`, a new record's value when the cell is blank;
 * `needed(name)`, the problem when a new record has no value.
 * @param {CenterWords} words
 * @returns {Defs}
 */
function sheetDefinitions(words) {
    /** @type {(k: string) => string} */
    const w = (k) => word(k, words);
    /** @type {(k: string) => string} */
    const W = (k) => Word(k, words);
    /** @type {(label: string) => { read: typeof yesNo, bad: (t: string) => string }} */
    const yesOrNo = (label) => ({ read: yesNo, bad: (t) => `"${t}" in ${label} isn't yes or no.` });
    /**
     * "role from lead to float"; "email from none to ana@example.org".
     * @type {(label: string, show?: (v: unknown) => unknown) => (was: unknown, now: unknown) => string}
     */
    const fromTo = (label, show = (v) => v) => (was, now) => `${label} from ${was === undefined || was === '' ? 'none' : show(was)} to ${show(now)}`;
    /** @type {Record<string, string[]>} */
    const roles = {
        lead: [w('lead'), 'lead', 'lead teacher', 'head teacher', 'teacher'],
        assistant: [w('assistant'), 'assistant', 'assistant teacher', 'aide'],
        float: [w('float'), 'float', 'floater', 'floating'],
        substitute: [w('substitute'), 'substitute', 'substitute teacher', 'sub', 'supply', 'supply teacher', 'on call'],
        // IMPORT-41 (D163): an admin, the fifth role.
        admin: [w('admin'), 'admin', 'administrator', 'director', 'office']
    };
    /**
     * A role from the file ("Lead", "Asst", "Sub"): 'lead', 'assistant', 'float', 'substitute' or 'admin', or a question.
     * @type {(cell: Cell, ask: Asker) => string | undefined}
     */
    const roleOf = (cell, ask) => {
        const t = cellText(cell);
        const found = Object.keys(roles).find((k) => roles[k].some((a) => nameKey(a) === nameKey(t)));
        return found ?? ask(`role:${nameKey(t)}`, `What role is "${t}"?`, Object.keys(roles).map((k) => ({ value: k, label: W(k) })));
    };
    /** @type {(v: unknown) => number | null} */
    const displayOrder = (v) => {
        const n = wholeNumber(v, 0);
        return n !== null && n <= 9999 ? n : null;
    };
    // A room's children: 4 digits, as the Rooms screen keeps them (Child_Count__c).
    const childCount = displayOrder;
    // A teacher's Email__c is an Email field, which holds 80 characters; checked as the Teachers screen checks it.
    /** @type {(v: unknown) => string | null} */
    const email = (v) => (cellText(v) && !emailError(cellText(v), 80) ? cellText(v) : null);
    // The roster is added just below, before the sheets are returned.
    const defs = /** @type {Defs} */ ({
        ageGroups: {
            title: W('ageGroups'),
            names: [w('ageGroups'), 'age groups', w('ageGroup'), 'age group', 'ratios'],
            columns: [
                { key: 'name', header: W('ageGroup'), aliases: [w('ageGroup'), 'age group', 'name', 'group'], required: true, width: 22 },
                {
                    key: 'children',
                    header: `Children per ${w('teacher')}`,
                    aliases: [`children per ${w('teacher')}`, 'children per teacher', 'children per adult', w('ratio'), 'ratio'],
                    required: true,
                    width: 22,
                    field: 'childrenPerTeacher',
                    read: ratio,
                    bad: (t) => `"${t}" isn't a number of children per ${w('teacher')}. Write a whole number from 1 to 999, such as 4 or 1:4.`,
                    said: (was, now) => `children per ${w('teacher')} from ${was ?? 'none'} to ${now}`,
                    needed: (name) => `"${name}" has no children per ${w('teacher')}, so it can't be added.`
                },
                {
                    key: 'nap',
                    header: `Children per ${w('teacher')} at ${w('nap')}`,
                    aliases: [`children per ${w('teacher')} at ${w('nap')}`, 'children per teacher at nap', `${w('nap')} ${w('ratio')}`, 'nap ratio'],
                    width: 30,
                    field: 'napChildrenPerTeacher',
                    read: ratio,
                    fresh: null,
                    bad: (t) => `"${t}" isn't a number of children per ${w('teacher')} at ${w('nap')}. Write a whole number from 1 to 999, or leave it blank for the same as usual.`,
                    said: (was, now) => `at ${w('nap')} from ${was ?? 'the same'} to ${now}`
                }
            ],
            example: ['Toddlers (example)', 4, 8]
        },
        rooms: {
            title: W('rooms'),
            names: [w('rooms'), 'rooms', w('room'), 'room', 'classrooms'],
            columns: [
                { key: 'name', header: W('room'), aliases: [w('room'), 'room', 'classroom', 'name'], required: true, width: 22 },
                { key: 'groups', header: W('ageGroups'), aliases: [w('ageGroups'), w('ageGroup'), 'age groups', 'age group', 'ages'], width: 26 },
                {
                    key: 'children',
                    header: 'Children',
                    aliases: ['children', 'child count', 'number of children', 'kids', 'enrollment', 'capacity'],
                    required: true,
                    width: 12,
                    field: 'childCount',
                    read: childCount,
                    bad: (t) => `"${t}" isn't a number of children. Write a whole number from 0 to 9999.`,
                    said: (was, now) => `children from ${was ?? 'none'} to ${now}`,
                    needed: (name) => `"${name}" has no number of children, so it can't be added.`
                },
                // The nap's two times are read together (planRooms).
                { key: 'napStart', header: `${W('nap')} starts`, aliases: [`${w('nap')} starts`, `${w('nap')} start`, 'nap starts', 'nap start', 'nap from'], width: 14 },
                { key: 'napEnd', header: `${W('nap')} ends`, aliases: [`${w('nap')} ends`, `${w('nap')} end`, 'nap ends', 'nap end', 'nap until', 'nap to'], width: 14 },
                {
                    key: 'order',
                    header: 'Order on screens',
                    aliases: ['order on screens', 'display order', 'order', 'sort'],
                    width: 18,
                    field: 'displayOrder',
                    read: displayOrder,
                    bad: (t) => `"${t}" isn't an order on screens. Write a whole number from 0 to 9999, or leave it blank.`,
                    said: (was, now) => `order on screens from ${was ?? 'none'} to ${now}`
                },
                { key: 'active', header: 'Active', aliases: ['active', 'in use'], width: 10, field: 'active', ...yesOrNo('Active'), heldAs: true, fresh: true, said: (was, now) => (now ? 'back in use' : 'no longer in use') }
            ],
            example: ['Toddlers 1 (example)', 'Toddlers (example)', 8, { time: '12:30' }, { time: '14:30' }, 1, 'yes']
        },
        teachers: {
            title: W('teachers'),
            names: [w('teachers'), 'teachers', w('teacher'), 'teacher', 'staff'],
            columns: [
                { key: 'name', header: 'Name', aliases: ['name', `${w('teacher')} name`, 'teacher name', 'full name', w('teacher'), 'teacher', 'staff'], required: true, width: 24 },
                {
                    key: 'role',
                    header: 'Role',
                    aliases: ['role', 'position', 'title'],
                    width: 14,
                    field: 'role',
                    read: roleOf,
                    // A role is said as one of the five Kvell reads, or as the text Kvell holds.
                    said: fromTo('role', (v) => w(/** @type {string} */ (v))),
                    needed: (name) => `"${name}" has no role. Write ${w('lead')}, ${w('assistant')}, ${w('float')}, ${w('substitute')} or ${w('admin')}.`
                },
                {
                    key: 'qualified',
                    header: `Qualified as ${w('lead')}`,
                    aliases: [`qualified as ${w('lead')}`, 'qualified as lead', 'qualified', 'lead qualified'],
                    width: 20,
                    field: 'qualifiedLead',
                    ...yesOrNo(`Qualified as ${w('lead')}`),
                    heldAs: false,
                    fresh: false,
                    said: fromTo(`qualified as ${w('lead')}`, (v) => (v ? 'yes' : 'no'))
                },
                {
                    key: 'email',
                    header: 'Email',
                    aliases: ['email', 'email address', 'e mail'],
                    width: 28,
                    field: 'email',
                    read: email,
                    note: true,
                    bad: (t) => `"${t}" isn't an email address Kvell can use, so it was left out`,
                    said: fromTo('email')
                },
                {
                    key: 'mobile',
                    header: 'Mobile',
                    aliases: ['mobile', 'mobile phone', 'cell', 'cell phone', 'phone', 'text'],
                    width: 16,
                    field: 'mobile',
                    read: (v) => (lengthOf(cellText(v)) <= 40 ? cellText(v) : null),
                    note: true,
                    bad: () => 'the mobile number is longer than 40 characters, so it was left out',
                    said: fromTo('mobile')
                },
                { key: 'active', header: 'Active', aliases: ['active', 'current'], width: 10, field: 'active', ...yesOrNo('Active'), heldAs: true, fresh: true, said: fromTo('active', (v) => (v === false ? 'no' : 'yes')) }
            ],
            example: ['Ana Example (example)', w('lead'), 'yes', 'ana@example.org', '555-0100', 'yes'],
            // A substitute is called in to cover, so the Usual week sheet has no row for them (TEACH-50, IMPORT-31).
            more: [['Sam Example (example)', w('substitute'), 'no', 'sam@example.org', '555-0101', 'yes']]
        },
        usualWeek: {
            title: 'Usual week',
            names: ['usual week', w('usualSchedule'), 'usual schedule', 'usual schedules', 'schedule', 'schedules', 'week'],
            columns: [
                { key: 'teacher', header: W('teacher'), aliases: [w('teacher'), 'teacher', 'name', 'staff'], required: true, width: 24 },
                { key: 'days', header: 'Days', aliases: ['days', 'day', 'weekday', 'weekdays'], required: true, width: 18 },
                { key: 'kind', header: 'What', aliases: ['what', 'kind', 'type', 'activity'], width: 16 },
                { key: 'room', header: W('room'), aliases: [w('room'), 'room', 'classroom', 'where'], width: 22 },
                { key: 'start', header: 'Starts', aliases: ['starts', 'start', 'start time', 'from', 'begins', 'in', 'time in'], required: true, width: 12 },
                { key: 'end', header: 'Ends', aliases: ['ends', 'end', 'end time', 'until', 'to', 'out', 'time out'], required: true, width: 12 },
                // IMPORT-37 (D154, D163): how a row repeats, each column optional; blank is every week.
                { key: 'repeats', header: 'Repeats', aliases: ['repeats', 'repeat', 'how often', 'frequency', 'rotation', 'pattern'], width: 16 },
                { key: 'dates', header: 'Dates', aliases: ['dates', 'chosen dates', 'on dates', 'which dates'], width: 24 },
                // IMPORT-43 (D197, R45): the weeks of the cycle a row is in ("1, 3"); blank is every week.
                { key: 'weeks', header: 'Weeks', aliases: ['weeks', 'which weeks', 'weeks of the cycle', 'cycle weeks'], width: 10 },
                // IMPORT-42 (D163): an older sheet's rotation start is still recognised, so a filled one is never
                // passed over and made weekly; not in the template.
                { key: 'firstDate', header: 'First date', aliases: ['first date', 'first week', 'rotation start', 'cycle start'], width: 14, inTemplate: false }
            ],
            example: ['Ana Example (example)', 'Monday to Friday', w('room'), 'Toddlers 1 (example)', { time: '07:30' }, { time: '15:30' }, 'Every week', '', '']
        }
    });
    // A roster (D153, IMPORT-33): one sheet naming each teacher and their room, with the Teachers
    // sheet's columns and, optionally, the days and times. Not in the template (IMPORT-4).
    // Each key asked for is one of the usual week's columns.
    /** @type {(key: string) => Column} */
    const week = (key) => ({ .../** @type {Column} */ (defs.usualWeek.columns.find((c) => c.key === key)), required: false });
    defs.roster = {
        title: 'Roster',
        names: ['roster', 'rosters', 'staff roster', `${w('teacher')} roster`, 'teacher roster', 'class list', 'class lists'],
        columns: [
            ...defs.teachers.columns,
            // Only a whole heading names a roster's room ("Classroom phone" doesn't).
            { ...week('room'), required: true, exact: true, aliases: [...week('room').aliases, `${w('room')} name`, 'room name', 'classroom name', 'assigned room', 'home room', 'homeroom'] },
            week('days'),
            week('start'),
            week('end'),
            week('repeats'),
            week('dates'),
            week('firstDate')
        ],
        inTemplate: false
    };
    return defs;
}

/**
 * The template workbook's sheets, for kvellSheets.writeWorkbook: each with its column names and one example row.
 * @param {CenterWords} words
 * @returns {WriteSheet[]}
 */
export function templateSheets(words) {
    // Every sheet in the template has its example row: only the roster, never in it, has none.
    return Object.values(sheetDefinitions(words)).filter((d) => d.inTemplate !== false).map((d) => ({ name: d.title, columns: d.columns.filter((c) => c.inTemplate !== false), rows: [/** @type {WriteCell[]} */ (d.example), ...(d.more ?? [])] }));
}

// ---------- finding a sheet's kind and its header row ----------

/**
 * How well a header names a column: 3 the same words, 2 holding them, 0 not.
 * @param {unknown} header
 * @param {unknown} alias
 * @returns {number}
 */
function headerScore(header, alias) {
    const h = norm(header);
    const a = norm(alias);
    if (!h || !a) return 0;
    if (h === a) return 3;
    return ` ${h} `.includes(` ${a} `) ? 2 : 0;
}

/**
 * Columns matched to headers, best matches first: { key: column index }.
 * @param {string[]} headers
 * @param {Column[]} columns
 * @returns {{ map: Record<string, number>, score: number }}
 */
function matchColumns(headers, columns) {
    /** @type {{ col: number, key: string, score: number }[]} */
    const pairs = [];
    headers.forEach((h, col) => {
        for (const c of columns) {
            const best = Math.max(0, ...c.aliases.map((a) => (c.exact && headerScore(h, a) < 3 ? 0 : headerScore(h, a) * 100 + norm(a).length)));
            if (best >= 200) pairs.push({ col, key: c.key, score: best });
        }
    });
    pairs.sort((a, b) => b.score - a.score || a.col - b.col);
    /** @type {Record<string, number>} */
    const map = {};
    const used = new Set();
    let score = 0;
    for (const p of pairs) {
        if (p.key in map || used.has(p.col)) continue;
        map[p.key] = p.col;
        used.add(p.col);
        score += p.score;
    }
    return { map, score };
}

/**
 * The header row (one row, or two when a merged heading sits over the column names) that best
 * names a kind's columns, in the first ten rows: { headerRow (0-based), map, score, missing }.
 * @param {Row[]} rows
 * @param {SheetDef} def
 * @returns {Found | null}
 */
function findHeader(rows, def) {
    /** @type {(Omit<Found, 'missing'> & { missing?: Column[] }) | null} */
    let best = null;
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
        /** @type {Cell[][]} */
        const tries = [rows[r] ?? []];
        if (r > 0) {
            const width = Math.max(rows[r - 1]?.length ?? 0, rows[r]?.length ?? 0);
            tries.push(Array.from({ length: width }, (x, c) => [rows[r - 1]?.[c], rows[r]?.[c]].map(cellText).filter(Boolean).join(' ')));
        }
        for (const headers of tries) {
            const { map, score } = matchColumns(headers.map(cellText), def.columns);
            if (!best || score > best.score) best = { headerRow: r, map, score, headers };
        }
    }
    if (!best || best.score === 0) return null;
    best.missing = def.columns.filter((c) => c.required && !(c.key in best.map));
    // Its missing columns were just found.
    return /** @type {Found} */ (best);
}

/** The columns only a teacher's own details fill (IMPORT-33): a sheet naming a room and one of them is a roster. */
const DETAILS = ['role', 'qualified', 'email', 'mobile', 'active'];

/**
 * Which kind a sheet is: by its name, otherwise by its column names. A roster (IMPORT-33) is a sheet
 * named Roster; a sheet named Teachers that has a room column; or, by its columns, one naming a
 * teacher and a room with a teacher's details or with no times, that names them better than any other
 * kind. A sheet with a What column, or with days, starts and ends, stays the usual week, as before.
 * @param {Sheet} sheet
 * @param {Defs} defs
 * @returns {Identified | null}
 */
function identify(sheet, defs) {
    const name = norm(sheet.name);
    // defs holds the five kinds, each by its kind (sheetDefinitions).
    const byTitle = /** @type {[SheetKind, SheetDef][]} */ (Object.entries(defs)).find(([, d]) => d.names.some((n) => norm(n) === name));
    const roster = findHeader(sheet.rows, defs.roster);
    const rosterFound = roster && !roster.missing.length;
    if (byTitle) {
        if (byTitle[0] === 'teachers' && rosterFound) return { kind: 'roster', ...roster };
        return { kind: byTitle[0], ...(findHeader(sheet.rows, byTitle[1]) ?? { headerRow: 0, map: {}, score: 0, missing: byTitle[1].columns.filter((c) => c.required) }) };
    }
    /** @type {Identified | null} */
    let best = null;
    // defs holds the five kinds, each by its kind (sheetDefinitions).
    for (const [kind, d] of /** @type {[SheetKind, SheetDef][]} */ (Object.entries(defs))) {
        if (kind === 'roster') continue;
        const h = findHeader(sheet.rows, d);
        if (h && !h.missing.length && (!best || h.score > best.score)) best = { kind, ...h };
    }
    // A What column, or days with starts and ends, is a usual week's, as it always was.
    const week = findHeader(sheet.rows, defs.usualWeek);
    const weekShaped = week && ('kind' in week.map || ['days', 'start', 'end'].every((k) => k in week.map));
    const rosterShaped = rosterFound && !weekShaped && (DETAILS.some((k) => k in roster.map) || !('start' in roster.map || 'end' in roster.map));
    if (rosterShaped && (!best || roster.score > best.score)) return { kind: 'roster', ...roster };
    return best;
}

/**
 * The headings of a sheet's header row that no column of its kind reads (IMPORT-36).
 * @param {Found} found
 * @returns {string[]}
 */
function unreadHeaders(found) {
    const used = new Set(Object.values(found.map));
    return (found.headers ?? []).map(cellText).filter((h, col) => h && !used.has(col));
}

// ---------- reading values ----------

/**
 * @param {unknown} v
 * @param {number} min
 * @returns {number | null}
 */
function wholeNumber(v, min) {
    const t = cellText(v);
    if (!/^\d+(\.0+)?$/.test(t)) return null;
    const n = Number(t);
    return n >= min ? n : null;
}

/**
 * Children per teacher: 4, "4", "1:4", "1 to 4" or "1/4", from 1 to 999 (3 digits, as the Age groups screen keeps them).
 * @param {unknown} v
 * @returns {number | null}
 */
function ratio(v) {
    const t = cellText(v).toLowerCase();
    const m = /^(?:1\s*(?::|to|\/)\s*)?(\d+)$/.exec(t);
    return m && Number(m[1]) >= 1 && Number(m[1]) <= 999 ? Number(m[1]) : null;
}

/**
 * @param {unknown} v
 * @returns {boolean | null | undefined}
 */
function yesNo(v) {
    const t = cellText(v).toLowerCase();
    if (!t) return undefined;
    if (['yes', 'y', 'true', 'x', '1', 'active'].includes(t)) return true;
    if (['no', 'n', 'false', '0', 'inactive'].includes(t)) return false;
    return null;
}

/**
 * Days written as "Monday", "Mon", "Mon-Fri", "Monday to Friday", "Mon, Wed" or "weekdays": [1..7], or null.
 * @param {unknown} v
 * @returns {number[] | null}
 */
function weekdaysOf(v) {
    const t = cellText(v).toLowerCase();
    if (!t) return null;
    if (/^(weekdays|every weekday|mon(day)?\s*(-|–|to|through|thru)\s*fri(day)?)$/.test(t)) return [1, 2, 3, 4, 5];
    /** @type {(s: string) => number | null} */
    const day = (s) => {
        const x = s.trim().replace(/\.$/, '');
        if (x.length < 2) return null;
        const i = WEEKDAYS.findIndex((d) => d.toLowerCase().startsWith(x) || (x.length >= 3 && x.startsWith(d.toLowerCase().slice(0, 3))));
        return i < 0 ? null : i + 1;
    };
    /** @type {Set<number>} */
    const out = new Set();
    for (const part of t.split(/\s*(?:,|;|&|\/|\band\b)\s*/).filter(Boolean)) {
        const range = part.split(/\s*(?:-|–|\bto\b|\bthrough\b|\bthru\b)\s*/);
        if (range.length === 2) {
            const [a, b] = range.map(day);
            if (!a || !b || b < a) return null;
            for (let d = a; d <= b; d++) out.add(d);
        } else {
            const d = day(part);
            if (!d) return null;
            out.add(d);
        }
    }
    return [...out].sort((a, b) => a - b);
}

/**
 * A time from a cell: { time: "HH:MM" }, { ask: { am, pm } } when it could be morning or evening,
 * or { bad: true }. Kvell's one time reader with `unsure: 'ask'` (IMPORT-10): an hour from 1 to 5
 * written with one digit and no AM or PM is asked, not guessed; `twelveHour` (the sheet writes AM and
 * PM elsewhere) asks for any hour from 1 to 9 written that way. `date1904`: the cell is from a workbook
 * saved with Excel's 1904 date system (a date and time as one number is counted from 1904).
 * @param {unknown} v
 * @param {boolean} twelveHour
 * @param {boolean} [date1904]
 * @returns {CellTime}
 */
function readTime(v, twelveHour, date1904) {
    const read = readAnyTime(v, { unsure: 'ask', twelveHour, date1904 });
    if (read && typeof read === 'object') return { ask: read };
    return read ? { time: read } : { bad: true };
}

/** @type {(t: TimeText) => number} */
const minutesOf = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** @type {(t: TimeText) => boolean} */
const offMark = (t) => minutesOf(t) % 5 !== 0;

// ---------- the plan ----------

/**
 * files: [{ fileName, sheets: [{ name, rows }] }] from kvellSheets. data: the records Kvell holds
 * (the rules input). answers: { questionId: value } given so far in this import. `from`: the first day
 * of a new school year (IMPORT-39, D153), today or later: every usual block the import changes takes
 * effect from that day instead of today (the old ones end the day before it), so nothing before it changes.
 * @param {{ files: Spreadsheet[], data?: Records | null, today: DateText, from?: DateText | null, words?: CenterWords,
 *   answers?: Record<string, unknown> }} input
 * @returns {Plan}
 */
export function planImport({ files, data, today, from, words, answers = {} }) {
    const defs = sheetDefinitions(words);
    /** @type {(k: string) => string} */
    const w = (k) => word(k, words);
    // What it found is added below (unread, unanswered, toSave, counts), before it is returned.
    /** @type {Omit<Plan, 'unread' | 'unanswered' | 'toSave' | 'counts'> & Partial<Plan>} */
    const plan = {
        sections: [],
        ignored: [],
        questions: [],
        steps: { ageGroups: [], rooms: [], teachers: [], blocks: [], ends: [] },
        before: {
            ageGroups: new Set((data?.ageGroups ?? []).map((g) => g.id)),
            rooms: new Set((data?.rooms ?? []).map((r) => r.id)),
            teachers: new Set((data?.teachers ?? []).map((t) => t.id)),
            blocks: new Set((data?.usualBlocks ?? []).map((b) => b.id))
        },
        today,
        // IMPORT-39: the day the import's usual blocks start: a new school year's first day, else today.
        // isDate has just said `from` is a date.
        from: isDate(from) && (!today || /** @type {DateText} */ (from) > today) ? /** @type {DateText} */ (from) : today
    };
    plan.unread = [];
    /** @type {Record<SheetKind, Source[]>} */
    const sources = { ageGroups: [], rooms: [], teachers: [], roster: [], usualWeek: [] };
    for (const file of files) {
        for (const sheet of file.sheets) {
            const found = identify(sheet, defs);
            const filled = sheet.rows.some((r) => r.some((c) => cellText(c)));
            if (!found) {
                if (filled) plan.ignored.push({ file: file.fileName, sheet: sheet.name });
                continue;
            }
            /** @type {Section} */
            const section = { key: `${file.fileName}|${sheet.name}`, kind: found.kind, title: defs[found.kind].title, file: file.fileName, sheet: sheet.name, adds: [], changes: [], same: [], problems: [], waiting: [] };
            plan.sections.push(section);
            if (found.missing.length) {
                section.problems.push({ text: `This sheet has no ${found.missing.map((c) => quoted(c.header)).join(' or ')} column, so it was skipped.` });
                continue;
            }
            sources[found.kind].push({ section, rows: sheet.rows, date1904: Boolean(sheet.date1904), ...found });
            const unread = unreadHeaders(found);
            if (unread.length) plan.unread.push({ file: file.fileName, sheet: sheet.name, columns: unread });
        }
    }
    // Its age groups, rooms and teachers by name are added just below, each before anything reads it.
    const ctx = /** @type {Ctx} */ ({ plan, data: data ?? {}, today, words, w, answers, defs, inFile: { teachers: new Map(), rooms: new Map() }, rosterRooms: new Map(), roomAlias: new Map(), rosterRoomRow: new Map() });
    ctx.groups = planAgeGroups(ctx, sources.ageGroups);
    ctx.rooms = planRooms(ctx, sources.rooms);
    // A roster's rows add or update their teachers as the Teachers sheet's do, then place them (IMPORT-33).
    ctx.teachers = planTeachers(ctx, [...sources.teachers, ...sources.roster]);
    planBlocks(ctx, sources.usualWeek, sources.roster);
    /** @type {(k: 'adds' | 'changes' | 'same' | 'problems') => number} */
    const count = (k) => plan.sections.reduce((n, s) => n + s[k].length, 0);
    plan.unanswered = plan.questions.filter((q) => q.answer === undefined).length;
    plan.toSave = Object.values(plan.steps).reduce((n, list) => n + list.length, 0);
    plan.counts = { adds: count('adds'), changes: count('changes'), same: count('same'), problems: count('problems') };
    // Each of its fields is now set.
    return /** @type {Plan} */ (plan);
}

/**
 * A step's row, and where it came from, kept in the history with each record it makes or changes (IMPORT-15).
 * @param {Section} section
 * @param {number} row
 * @returns {{ row: number, from: From }}
 */
function fromRow(section, row) {
    return { row, from: { file: section.file, sheet: section.sheet, row } };
}

/**
 * Each filled row after a source's header: { row (1-based, as the sheet shows it), get(key) }.
 * @param {Source} source
 * @returns {RowReader[]}
 */
function rowsOf(source) {
    /** @type {RowReader[]} */
    const out = [];
    for (let i = source.headerRow + 1; i < source.rows.length; i++) {
        const cells = source.rows[i] ?? [];
        if (!cells.some((c) => cellText(c))) continue;
        /** @type {(key: string) => Cell} */
        const get = (key) => (key in source.map ? cells[source.map[key]] ?? null : null);
        out.push({ row: i + 1, get, text: (key) => cellText(get(key)), section: source.section, date1904: source.date1904 });
    }
    return out;
}

/** @type {(text: string) => boolean} */
const isExampleText = (text) => /\(example\)\s*$/i.test(text);

/**
 * The template's example rows are left out, said once per sheet.
 * @param {RowReader} r
 * @param {string} key
 * @returns {boolean}
 */
function isExample(r, key) {
    if (!isExampleText(r.text(key))) return false;
    r.section.same.push({ row: r.row, text: `Row ${r.row}: template example, skipped.` });
    return true;
}

/**
 * A question, asked once for this import whatever rows it covers: its answer if given (and one of
 * its choices), otherwise undefined, and the rows wait for it. `choices` 'number' asks for a whole
 * number from 0 to 9999, typed (a new room's children, IMPORT-35): `given` keeps what was typed.
 * @param {Ctx} ctx
 * @param {string} id
 * @param {string} text
 * @param {Choice[] | 'number'} choices
 * @param {number} row
 * @param {Section} section
 * @returns {string | number | undefined}
 *
 * @overload
 * @param {Ctx} ctx
 * @param {string} id
 * @param {string} text
 * @param {'number'} choices
 * @param {number} row
 * @param {Section} section
 * @returns {number | undefined}
 *
 * @overload
 * @param {Ctx} ctx
 * @param {string} id
 * @param {string} text
 * @param {Choice[]} choices
 * @param {number} row
 * @param {Section} section
 * @returns {string | undefined}
 */
function ask(ctx, id, text, choices, row, section) {
    let q = ctx.plan.questions.find((x) => x.id === id);
    if (!q) {
        const given = ctx.answers[id];
        const number = choices === 'number';
        const typed = number ? wholeNumber(given, 0) : null;
        // An answer given is one of the choices' values, which are text.
        const answer = number ? (typed !== null && typed <= 9999 ? typed : undefined) : choices.some((c) => c.value === given) ? /** @type {string} */ (given) : undefined;
        q = { id, text, choices: number ? [] : choices, ...(number ? { number, given: cellText(given) } : {}), rows: [], answer, section: section.title };
        ctx.plan.questions.push(q);
    }
    if (!q.rows.includes(row)) q.rows.push(row);
    if (q.answer === undefined && !section.waiting.includes(row)) section.waiting.push(row);
    return q.answer;
}

/**
 * @param {Section} section
 * @param {number} row
 * @param {string} text
 */
function problem(section, row, text) {
    section.problems.push({ row, text: `Row ${row}: ${text}` });
}

/**
 * Records Kvell holds with this name; when there are several, which one is a question. Returns { id } or { new: true } or undefined (waiting).
 * @template {AgeGroup | Room | Teacher} T
 * @param {Ctx} ctx
 * @param {T[]} list
 * @param {string} name
 * @param {RowReader} r
 * @param {string} label
 * @param {(record: T) => string} facts
 * @returns {{ id: Id, record: T, new?: undefined } | { new: true, id?: undefined, record?: undefined } | undefined}
 */
function matchHeld(ctx, list, name, r, label, facts) {
    const held = list.filter((x) => nameKey(x.name) === nameKey(name));
    if (held.length <= 1) return held[0] ? { id: held[0].id, record: held[0] } : { new: true };
    const choices = held.map((x, i) => ({ value: x.id, label: `The ${['first', 'second', 'third', 'fourth', 'fifth'][i] ?? `number ${i + 1}`}: ${facts(x)}` }));
    choices.push({ value: 'new', label: 'Add a new one' });
    const answer = ask(ctx, `same:${label}:${nameKey(name)}`, `There are ${held.length} ${label} called "${name.trim()}". Which one is this?`, choices, r.row, r.section);
    if (answer === undefined) return undefined;
    // Any other answer is the id of one of the records offered.
    return answer === 'new' ? { new: true } : { id: answer, record: /** @type {T} */ (held.find((x) => x.id === answer)) };
}

/**
 * One row loop for the sheets of records (age groups, rooms, teachers), driven by the sheet's
 * columns (sheetDefinitions): leave out the example row, a row with no name and a name given
 * twice; read each column's value (a problem leaves the row out); find the record Kvell holds by
 * name; then add it, or change and describe what differs, or say it is already the same. `kind`
 * keeps only what is special to it:
 * - one: the word for one record ("room"); facts(record): how a record Kvell holds is told apart;
 * - known: what Kvell holds by name to start from (records the file adds join it);
 * - repeatSaid(r): false when a name given twice is said another way (a room's age groups);
 * - before(row) / after(row): its own reading before and after the columns', false to leave the row out;
 * - fresh(row, record): a new record's last values; addSaid(row, record): what adding it says;
 * - added(row): after a new record is planned; changed(row, held, changes, said): its own changes,
 *   returning what its step carries beside the record.
 * Returns what Kvell will have by name: { id, name } (no id until saved).
 * @template {keyof ListRecord} L
 * @param {Ctx} ctx
 * @param {Source[]} sources
 * @param {L} list
 * @param {RecordKind<L>} kind
 * @returns {Map<string, Ref>}
 */
function planRecords(ctx, sources, list, kind) {
    // A column that fills a field says how it reads it and how it says a change (sheetDefinitions).
    const columns = /** @type {FieldColumn[]} */ (ctx.defs[list].columns.filter((c) => c.field));
    // The list holds the records of its kind.
    const held = /** @type {ListRecord[L][]} */ (ctx.data[list] ?? []);
    const known = kind.known ?? new Map();
    const seen = new Map();
    for (const source of sources) {
        for (const r of rowsOf(source)) {
            if (isExample(r, 'name')) continue;
            const name = r.text('name');
            if (!name) {
                problem(r.section, r.row, `no ${ctx.w(kind.one)} name, so it was skipped.`);
                continue;
            }
            const key = nameKey(name);
            if (seen.has(key)) {
                if (kind.repeatSaid?.(r) !== false) problem(r.section, r.row, `"${name}" is also on row ${seen.get(key)}, so Kvell used row ${seen.get(key)}.`);
                continue;
            }
            seen.set(key, r.row);
            ctx.inFile[list]?.set(key, r);
            // A kind's own fields (a room's age groups and nap) are set by its before and after, before anything reads them.
            const row = /** @type {ListRow[L]} */ (/** @type {PlanRow} */ ({ r, name, key, values: {}, notes: [], waiting: false }));
            if (kind.before?.(row) === false || !readColumns(ctx, row, columns) || kind.after?.(row) === false) continue;
            const match = matchHeld(ctx, held, name, r, word(list, ctx.words), kind.facts);
            if (!match || row.waiting) continue;
            for (const n of row.notes) problem(r.section, r.row, `${n}.`);
            if (match.new) {
                const missing = columns.find((c) => c.needed && row.values[c.field] === undefined);
                if (missing) {
                    // Found by its needed.
                    problem(r.section, r.row, /** @type {(name: string) => string} */ (missing.needed)(name));
                    continue;
                }
                /** @type {Fields} */
                const record = { name };
                for (const c of columns) if ((row.values[c.field] ?? c.fresh) !== undefined) record[c.field] = row.values[c.field] ?? c.fresh;
                kind.fresh?.(row, record);
                ctx.plan.steps[list].push({ ...fromRow(r.section, r.row), record, ...(row.step ?? {}) });
                known.set(key, { name });
                kind.added?.(row);
                r.section.adds.push({ row: r.row, text: `Row ${r.row}: add ${kind.addSaid(row, record)}.` });
                continue;
            }
            const x = match.record;
            known.set(key, { id: x.id, name: x.name });
            /** @type {Fields} */
            const changes = {};
            /** @type {string[]} */
            const said = [];
            for (const c of columns) {
                const now = row.values[c.field];
                // A record Kvell holds, read by the column's field.
                const was = /** @type {Fields} */ (x)[c.field] ?? c.heldAs;
                if (now === undefined || now === was) continue;
                changes[c.field] = now;
                said.push(c.said(was, now));
            }
            const extra = kind.changed?.(row, x, changes, said) ?? {};
            if (!said.length) {
                r.section.same.push({ row: r.row, text: `Row ${r.row}: ${name}`, record: true });
                continue;
            }
            ctx.plan.steps[list].push({ ...fromRow(r.section, r.row), record: { id: x.id, ...changes }, ...extra });
            r.section.changes.push({ row: r.row, text: `Row ${r.row}: ${x.name?.trim() || name}: ${said.join('; ')}.` });
        }
    }
    return known;
}

/**
 * A row's values, column by column, into row.values: false (with the problem said) when one can't be read.
 * @param {Ctx} ctx
 * @param {PlanRow} row
 * @param {FieldColumn[]} columns
 * @returns {boolean}
 */
function readColumns(ctx, row, columns) {
    const { r } = row;
    /** @type {Asker} */
    const asked = (id, text, choices) => {
        const answer = ask(ctx, id, text, choices, r.row, r.section);
        if (answer === undefined) row.waiting = true;
        return answer;
    };
    for (const c of columns) {
        const text = r.text(c.key);
        if (!text) continue;
        const value = c.read(r.get(c.key), asked);
        // A column whose read can give null says why (the role, which asks instead, has no bad and never gives null).
        if (value === null && c.note) row.notes.push(/** @type {(text: string) => string} */ (c.bad)(text));
        else if (value === null) {
            // A column whose read can give null says why (the role, which asks instead, has no bad and never gives null).
            problem(r.section, r.row, /** @type {(text: string) => string} */ (c.bad)(text));
            return false;
        } else if (value !== undefined) row.values[c.field] = value;
    }
    return true;
}

/**
 * @param {Ctx} ctx
 * @param {Source[]} sources
 * @returns {Map<string, Ref>}
 */
function planAgeGroups(ctx, sources) {
    return planRecords(ctx, sources, 'ageGroups', {
        one: 'ageGroup',
        known: new Map((ctx.data.ageGroups ?? []).map((g) => [nameKey(g.name), { id: g.id, name: g.name }])),
        facts: (g) => `1 to ${g.childrenPerTeacher ?? '?'}`,
        addSaid: ({ name }, g) => `${name}, 1 to ${g.childrenPerTeacher}${g.napChildrenPerTeacher ? `, at ${ctx.w('nap')} 1 to ${g.napChildrenPerTeacher}` : ''}`,
        // FILE-4: no longer than the Age groups screen keeps a name.
        before: ({ r, name }) => {
            if (lengthOf(name) <= 80) return true;
            problem(r.section, r.row, `the name is longer than 80 characters.`);
            return false;
        }
    });
}

/**
 * Rooms: their age groups (a question when two rows differ, D40) and their nap.
 * @param {Ctx} ctx
 * @param {Source[]} sources
 * @returns {Map<string, Ref>}
 */
function planRooms(ctx, sources) {
    const held = ctx.data.rooms ?? [];
    let order = Math.max(0, ...held.map((x) => Number(x.displayOrder) || 0));
    /** @type {(id: Id | undefined) => string} */
    const groupName = (id) => (ctx.data.ageGroups ?? []).find((g) => g.id === id)?.name ?? '?';
    // A room on two rows with different age groups: mixed-age (both), or one of them? (D40)
    /** @type {(r: RowReader) => string[]} */
    const groupsOf = (r) => r.text('groups').split(/\s*(?:,|;|\/|&|\band\b)\s*/).filter(Boolean);
    /** @type {(a: RowReader, b: RowReader) => boolean} */
    const sameGroups = (a, b) => nameKey(groupsOf(a).join(',')) === nameKey(groupsOf(b).join(','));
    /** @type {Map<string, RowReader[]>} */
    const rowsByName = new Map();
    for (const source of sources) {
        for (const r of rowsOf(source)) {
            const key = nameKey(r.text('name'));
            if (key && !isExampleText(r.text('name'))) rowsByName.set(key, [...(rowsByName.get(key) ?? []), r]);
        }
    }
    return planRecords(ctx, sources, 'rooms', {
        one: 'room',
        known: new Map(held.map((x) => [nameKey(x.name), { id: x.id, name: x.name }])),
        facts: (x) => `${x.childCount ?? '?'} children`,
        repeatSaid: (r) => {
            // Every named row of the sheet is in rowsByName.
            const same = /** @type {RowReader[]} */ (rowsByName.get(nameKey(r.text('name'))));
            return !same.some((x) => !sameGroups(x, same[0]));
        },
        before: (row) => {
            const { r, name, key } = row;
            if (lengthOf(name) > 80) {
                problem(r.section, r.row, `the name is longer than 80 characters.`);
                return false;
            }
            // Every named row of the sheet is in rowsByName.
            const same = /** @type {RowReader[]} */ (rowsByName.get(key));
            row.groupNames = groupsOf(r);
            if (!(same.length > 1 && same.some((x) => !sameGroups(x, r)))) return true;
            /** @type {string[][]} */
            const lists = [];
            for (const x of same) if (!lists.some((l) => nameKey(l.join(',')) === nameKey(groupsOf(x).join(',')))) lists.push(groupsOf(x));
            const union = [...new Map(lists.flat().map((g) => [nameKey(g), g])).values()];
            const choices = [{ value: 'all', label: `Both: a mixed-age ${ctx.w('room')} (${union.join(', ')})` }, ...lists.map((l) => ({ value: nameKey(l.join(',')), label: `Only ${l.join(', ') || `no ${ctx.w('ageGroup')}`}` }))];
            const answer = ask(ctx, `room-groups:${key}`, `"${name}" is on rows ${same.map((x) => x.row).join(' and ')} with different ${ctx.w('ageGroups')}. Which does it have?`, choices, r.row, r.section);
            if (answer === undefined) return false;
            // Any other answer is one of the lists offered.
            row.groupNames = answer === 'all' ? union : /** @type {string[]} */ (lists.find((l) => nameKey(l.join(',')) === answer));
            return true;
        },
        /** @param {RoomReading} row its nap is read here; null leaves the row out, so later steps see one */
        after: (row) => {
            const { r, name } = row;
            row.nap = napWindow(ctx, r);
            if (row.nap === null) return false;
            // Its age groups, by name, among those Kvell holds or the file adds.
            row.groupIds = [];
            row.unknown = [];
            for (const g of row.groupNames) {
                const found = ctx.groups.get(nameKey(g));
                if (found) row.groupIds.push(found.id ? { id: found.id } : { name: found.name });
                else row.unknown.push(g);
            }
            const { groupIds, unknown } = row;
            if (unknown.length) {
                // any: none here; "aren't any" is a word of the message, which the check for `any` types reads as one.
                problem(r.section, r.row, `${unknown.map(quoted).join(', ')} ${unknown.length === 1 ? "isn't one" : "aren't any"} of your ${ctx.w('ageGroups')}.${groupIds.length ? '' : ` Please choose one for "${name}" in ${Word('rooms', ctx.words)}.`}`);
            }
            row.groupsSaid = andList(groupIds.map((g) => g.name ?? groupName(g.id)));
            row.step = { groups: groupIds };
            return true;
        },
        fresh: ({ nap }, record) => {
            if (record.displayOrder === undefined) record.displayOrder = Math.min(9999, ++order);
            Object.assign(record, { napStart: nap.start ?? null, napEnd: nap.end ?? null });
        },
        added: ({ r, name, groupIds, unknown }) => {
            if (!groupIds.length && !unknown.length) problem(r.section, r.row, `"${name}" has no ${ctx.w('ageGroup')}. Add one in ${Word('rooms', ctx.words)}.`);
        },
        addSaid: ({ name, groupsSaid, nap }, x) => `${name}${groupsSaid ? `, ${groupsSaid}` : ''}, ${x.childCount} children${nap.start ? `, ${ctx.w('nap')} ${clock(nap.start)} to ${clock(nap.end)}` : ''}`,
        changed: ({ nap, groupNames, groupIds, groupsSaid }, x, changes, said) => {
            if (nap.start && (nap.start !== x.napStart || nap.end !== x.napEnd)) {
                Object.assign(changes, { napStart: nap.start, napEnd: nap.end });
                said.push(`${ctx.w('nap')} now ${clock(nap.start)} to ${clock(nap.end)} (${x.napStart ? `was ${clock(x.napStart)} to ${clock(x.napEnd)}` : 'had none'})`);
            }
            const before = [...(x.ageGroupIds ?? [])].sort();
            const after = groupIds.filter((g) => g.id).map((g) => g.id).sort();
            if (groupNames.length && (groupIds.some((g) => !g.id) || before.join() !== after.join())) {
                said.push(`${ctx.w('ageGroups')} from ${before.map(groupName).join(', ') || 'none'} to ${groupsSaid || 'none'}`);
            }
            return groupNames.length ? { groups: groupIds } : {};
        }
    });
}

/**
 * A room's nap window from its row: { start, end } (both blank: {}), or null with a problem said.
 * @param {Ctx} ctx
 * @param {RowReader} r
 * @returns {Nap | null}
 */
function napWindow(ctx, r) {
    const s = r.text('napStart');
    const e = r.text('napEnd');
    if (!s && !e) return {};
    if (!s || !e) {
        problem(r.section, r.row, `${ctx.w('nap')} needs both a start and an end, or neither.`);
        return null;
    }
    const twelve = /[ap]\.?m?\.?$/i.test(s) || /[ap]\.?m?\.?$/i.test(e);
    const times = timesOf(ctx, r, twelve, [['napStart', 'start'], ['napEnd', 'end']], {
        bad: (key, label) => `"${r.text(key)}" isn't a time for the ${ctx.w('nap')}'s ${label}. Write it like 12:30 PM.`,
        ask: (key, label) => `${Word('nap', ctx.words)} ${label}s "${r.text(key)}" on the ${r.section.title} sheet: morning or afternoon?`,
        offMark: `the ${ctx.w('nap')}'s times must be on 5-minute marks (12:30, not 12:32).`,
        order: `the ${ctx.w('nap')} must end after it starts.`
    });
    return times && { start: times[0], end: times[1] };
}

/**
 * A row's start and end ([[key, label], [key, label]]), read as its sheet writes times: [start,
 * end], or null with the problem said, or waiting on a question. `say` holds the words.
 * @param {Ctx} ctx
 * @param {RowReader} r
 * @param {boolean} twelve
 * @param {[string, string][]} keys
 * @param {{ bad: (key: string, label: string) => string, ask: (key: string, label: string) => string, offMark: string, order: string }} say
 * @returns {TimeText[] | null}
 */
function timesOf(ctx, r, twelve, keys, say) {
    /** @type {TimeText[]} */
    const times = [];
    for (const [key, label] of keys) {
        const t = readTime(r.get(key), twelve, r.date1904);
        if (t.bad) {
            problem(r.section, r.row, say.bad(key, label));
            return null;
        }
        if (t.ask) {
            const answer = ask(ctx, `time:${r.section.key}:${key}:${r.text(key)}`, say.ask(key, label), [{ value: t.ask.am, label: clock(t.ask.am) }, { value: t.ask.pm, label: clock(t.ask.pm) }], r.row, r.section);
            if (answer === undefined) return null;
            times.push(answer);
        } else times.push(t.time);
    }
    if (times.some(offMark)) {
        problem(r.section, r.row, say.offMark);
        return null;
    }
    if (minutesOf(times[1]) <= minutesOf(times[0])) {
        problem(r.section, r.row, say.order);
        return null;
    }
    return times;
}

/**
 * Teachers: no name over 80 characters; those already in Kvell can be named on the usual week without being on the sheet.
 * @param {Ctx} ctx
 * @param {Source[]} sources
 * @returns {Map<string, Ref>}
 */
function planTeachers(ctx, sources) {
    const held = ctx.data.teachers ?? [];
    const known = planRecords(ctx, sources, 'teachers', {
        one: 'teacher',
        // A teacher's role is a required field (docs/data.md), so one Kvell holds has it.
        facts: (t) => [Word(/** @type {string} */ (t.role), ctx.words), t.email, !activeOn(t, ctx.today) ? 'inactive' : ''].filter(Boolean).join(', '),
        // A roster names a teacher once per room or set of days: their details come from their first row (IMPORT-33).
        repeatSaid: (r) => {
            if (r.section.kind !== 'roster') return true;
            // A name given again was kept with its first row, before this one was read (planRecords).
            const first = /** @type {RowReader} */ (ctx.inFile.teachers.get(nameKey(r.text('name'))));
            const differ = DETAILS.filter((k) => r.text(k) && first.text(k) && nameKey(r.text(k)) !== nameKey(first.text(k)));
            if (differ.length) {
                // Each of a teacher's details is one of the roster's columns.
                const labels = differ.map((k) => /** @type {Column} */ (ctx.defs.roster.columns.find((c) => c.key === k)).header.toLowerCase());
                const where = first.section === r.section ? `row ${first.row}` : `${first.section.title}, row ${first.row}`;
                problem(r.section, r.row, `${r.text('name')}'s ${andList(labels)} ${differ.length === 1 ? 'differs' : 'differ'} from ${where}, so Kvell used ${where}.`);
            }
            return false;
        },
        before: ({ r, name }) => {
            if (lengthOf(name) <= 80) return true;
            problem(r.section, r.row, `the name is longer than 80 characters.`);
            return false;
        },
        // A new teacher has a role: a row with none isn't added (its needed).
        addSaid: ({ name }, t) => `${name}, ${word(/** @type {string} */ (t.role), ctx.words)}${t.qualifiedLead && t.role !== 'lead' ? `, qualified as ${ctx.w('lead')}` : ''}`
    });
    for (const t of held) if (!known.has(nameKey(t.name)) && held.filter((x) => nameKey(x.name) === nameKey(t.name)).length === 1) known.set(nameKey(t.name), { id: t.id, name: t.name });
    return known;
}

/**
 * @param {Ctx} ctx
 * @param {RowReader} r
 * @returns {string | undefined}
 */
function kindOf(ctx, r) {
    const t = r.text('kind');
    if (!t) return r.text('room') ? 'room' : undefined;
    /** @type {Record<string, string[]>} */
    const kinds = {
        room: [ctx.w('room'), 'room', 'classroom', 'in room'],
        break: [ctx.w('break'), 'break', 'lunch', 'lunch break'],
        planning: [ctx.w('planning'), 'planning time', 'planning', 'prep', 'prep time'],
        onShift: ['on shift', 'shift', 'floating', ctx.w('float'), 'float'],
        // IMPORT-37, R37: when they can be called in; it places nobody.
        available: ['available', 'availability', 'can be called', 'can be called in', 'free to cover']
    };
    const found = Object.keys(kinds).find((k) => kinds[k].some((a) => nameKey(a) === nameKey(t)));
    if (found) return found;
    /** @type {Record<string, string>} */
    const label = { room: `In a ${ctx.w('room')}`, break: Word('break', ctx.words), planning: Word('planning', ctx.words), onShift: 'On shift, in no room', available: 'Available: can be called in' };
    return ask(ctx, `kind:${nameKey(t)}`, `What is "${t}" on the ${Word('usualSchedule', ctx.words)} sheet?`, Object.keys(kinds).map((k) => ({ value: k, label: label[k] })), r.row, r.section);
}

/** @type {(ctx: Ctx, kind: string, roomName?: string) => string | undefined} */
const KIND_SAID = (ctx, kind, roomName) => (kind === 'room' ? roomName : kind === 'onShift' ? 'on shift' : kind === 'available' ? 'available' : word(kind, ctx.words));

/** @type {Record<string, string[]>} */
const REPEAT_WORDS = {
    weekly: ['every week', 'weekly', 'each week'],
    dates: ['on chosen dates', 'chosen dates', 'on dates', 'dates', 'dates only', 'on these dates', 'specific dates']
};
/** @type {Record<string, string>} */
const REPEAT_LABELS = { weekly: 'Every week', dates: 'On chosen dates' };
// IMPORT-40 (D163): a usual schedule repeats every week; a row asking for every few weeks isn't read, never made weekly.
const EVERY_FEW_WEEKS = ['every 2 weeks', 'every two weeks', 'every other week', 'alternate weeks', 'fortnightly', 'every second week',
    'every 3 weeks', 'every three weeks', 'every third week', 'every 4 weeks', 'every four weeks', 'every fourth week'];

/**
 * IMPORT-37 (D154, D163, R36): how a row repeats, from its Repeats and Dates: { repeats, dates? }; null
 * when it can't be used (said for the row, which is left out); undefined while a question waits. Blank
 * Repeats is every week, or on chosen dates when Dates are given. Words Kvell doesn't know are asked
 * about, never guessed; IMPORT-40: every 2, 3 or 4 weeks (or every other week) isn't a repeat
 * Kvell keeps, so the row isn't read, and that is said. Chosen dates need Dates. What a repeat doesn't
 * use is left out and said.
 * @param {Ctx} ctx
 * @param {RowReader} r
 * @returns {Repeat | null | undefined}
 */
function repeatOfRow(ctx, r) {
    const t = r.text('repeats');
    if (t && EVERY_FEW_WEEKS.some((a) => nameKey(a) === nameKey(t))) {
        problem(r.section, r.row, `"${t}" isn't read: Kvell repeats a ${ctx.w('usualSchedule')} every week, or on chosen dates. The row was left out.`);
        return null;
    }
    // IMPORT-42: a first date belongs to a rotation, which Kvell no longer keeps; the row isn't made weekly.
    if (r.text('firstDate')) {
        problem(r.section, r.row, `A first date ("${r.text('firstDate')}") isn't read: Kvell repeats a ${ctx.w('usualSchedule')} every week, or on chosen dates, with no rotation. The row was left out.`);
        return null;
    }
    let repeats = t ? Object.keys(REPEAT_WORDS).find((k) => REPEAT_WORDS[k].some((a) => nameKey(a) === nameKey(t))) : r.text('dates') ? 'dates' : 'weekly';
    if (!repeats) {
        repeats = ask(ctx, `repeats:${nameKey(t)}`, `How often does "${t}" on the ${r.section.title} sheet repeat?`, Object.keys(REPEAT_LABELS).map((k) => ({ value: k, label: REPEAT_LABELS[k] })), r.row, r.section);
        if (repeats === undefined) return undefined;
    }
    /** @type {(v: unknown) => DateText | '' | null} */
    const readOne = (v) => readDate(v, { today: ctx.today, date1904: r.date1904 });
    if (repeats !== 'dates') {
        if (r.text('dates')) problem(r.section, r.row, `Dates are only read for a block on chosen dates, so Kvell left out "${r.text('dates')}".`);
        const weeks = weeksOfRow(ctx, r);
        if (weeks === null) return null;
        return weeks.length ? { repeats, weeks } : { repeats };
    }
    if (r.text('weeks')) problem(r.section, r.row, `Weeks aren't read for a block on chosen dates, so Kvell left out "${r.text('weeks')}".`);
    const cell = r.get('dates');
    /** @type {Cell[]} */
    const parts = typeof cell === 'number' ? [cell] : datesInCell(r.text('dates'));
    if (!parts.length) {
        problem(r.section, r.row, 'on chosen dates needs its Dates, separated by commas. The row was left out.');
        return null;
    }
    const dates = parts.map(readOne);
    const bad = parts.filter((p, i) => !dates[i]);
    if (bad.length) {
        problem(r.section, r.row, `${andList(bad.map((p) => quoted(cellText(p))))} ${bad.length === 1 ? "isn't a date" : "aren't dates"} Kvell can read. Write dates like 9/8/2026, separated by commas. The row was left out.`);
        return null;
    }
    if (r.text('days')) problem(r.section, r.row, `Days aren't read for a block on chosen dates, so Kvell left out "${r.text('days')}".`);
    // Every one was read as a date: none is bad.
    return { repeats, dates: /** @type {DateText[]} */ ([...new Set(dates)].sort()) };
}

/**
 * IMPORT-43 (D197, R45): a row's Weeks, the weeks of the center's cycle it is in ("1, 3", "1 and 3"),
 * as numbers in order; none (blank) is every week. null when they can't be used, said for the row, which
 * is left out: weeks while the center's schedules repeat every week (set the weeks in Setup first, or the
 * row would be every week), or a week the cycle doesn't have.
 * @param {Ctx} ctx
 * @param {RowReader} r
 * @returns {number[] | null}
 */
function weeksOfRow(ctx, r) {
    const t = r.text('weeks');
    if (!t) return [];
    const cycle = cycleWeeks(ctx.data.center);
    if (cycle <= 1) {
        problem(r.section, r.row, `Weeks ("${t}") are read only when schedules repeat over several weeks. Choose how many in Setup, Your ${Word('center', ctx.words)}, then import again. The row was left out.`);
        return null;
    }
    const parts = t.split(/\s*(?:,|;|&|\band\b|\s)\s*/i).map((x) => x.replace(/^weeks?\s*/i, '').trim()).filter(Boolean);
    const bad = parts.filter((x) => !/^\d+$/.test(x) || Number(x) < 1 || Number(x) > cycle);
    if (bad.length || !parts.length) {
        problem(r.section, r.row, `Weeks "${t}" can't be read: write weeks from 1 to ${cycle}, such as 1, 3. The row was left out.`);
        return null;
    }
    const weeks = [...new Set(parts.map(Number))].sort((a, b) => a - b);
    // Every week of the cycle is every week.
    return weeks.length === cycle ? [] : weeks;
}

/**
 * A Dates cell's dates as written, apart: separated by commas, semicolons or lines; a year after a comma ("Sep 8, 2026") stays with its date.
 * @param {string} text
 * @returns {string[]}
 */
function datesInCell(text) {
    /** @type {string[]} */
    const out = [];
    for (const piece of text.split(/[;\n]/)) {
        for (const token of piece.split(',').map((x) => x.trim()).filter(Boolean)) {
            if (/^\d{4}$/.test(token) && out.length) out[out.length - 1] += `, ${token}`;
            else out.push(token);
        }
    }
    return out;
}

/**
 * How a block repeats, in words for a plan's line, its dates said as the Teachers screen says them
 * (shortDate: the year added when it isn't today's): '' every week, ", on Tue, Dec 8 and Tue, Dec 22".
 * A block Kvell holds that once repeated every few weeks (D163) is said as the Teachers screen says it.
 * @param {FileBlock} block
 * @param {DateText} today
 * @returns {string}
 */
function repeatWords(block, today) {
    // IMPORT-43: a weekly block in some weeks of the cycle says which.
    const weeks = repeatPart(block).weeks ?? [];
    if (weeks.length) return `, in ${weeks.length === 1 ? 'week' : 'weeks'} ${andList(weeks.map(String))}`;
    if (!block.repeats || block.repeats === 'weekly') return '';
    /** @type {(d: DateText) => string} */
    const day = (d) => (isDate(d) ? shortDate(d, today) : d);
    // A block on chosen dates always has its dates (repeatPart).
    if (block.repeats === 'dates') return `, on ${andList(/** @type {DateText[]} */ (block.dates).map(day))}`;
    return everyFewWeeks(block) ? `, every ${everyFewWeeks(block)} weeks (no longer used)` : `, repeats "${block.repeats}"`;
}

/**
 * The usual week's rows and the roster's placements (IMPORT-33, IMPORT-34) as one week per teacher,
 * then each teacher's week against Kvell's (IMPORT-7). A roster's rooms are settled first, so a room
 * it adds (or a typo it names) is one the usual week's rows can use too (IMPORT-35).
 * @param {Ctx} ctx
 * @param {Source[]} sources
 * @param {Source[]} [rosterSources]
 */
function planBlocks(ctx, sources, rosterSources = []) {
    const today = ctx.today;
    // IMPORT-39: Kvell's week as it stands on the day the import takes effect (today, or a new school year's first day).
    const on = ctx.plan.from;
    /** @type {(b: UsualBlock) => boolean} */
    const current = (b) => !b.effectiveUntil || b.effectiveUntil >= on;
    const blocks = ctx.data.usualBlocks ?? [];
    /** @type {(ref: Ref | null | undefined) => string} */
    const roomName = (ref) => ref?.name ?? (ctx.data.rooms ?? []).find((x) => x.id === ref?.id)?.name ?? '?';
    /** @type {Map<string, Wanted[]>} */
    const wanted = new Map(); // teacher key -> [{ row, block, section, name, source }]
    /** @type {Map<string, { r: RowReader, dup: Wanted, days: Set<number | null> }>} */
    const repeats = new Map(); // a row and the row it repeats -> { r, dup, days }: said once for the row
    /**
     * A row's blocks, one per day, each once for its teacher; a day another row already gives is said
     * once for the row. `source` says where a roster's times came from: 'file', 'kvell' (the block
     * Kvell holds), 'room' or 'center' (their hours). `repeat` is how they repeat (IMPORT-37): a
     * block on chosen dates is one block, its day null.
     * @type {Place}
     */
    const place = (r, teacher, days, kind, roomRef, times, source = 'file', repeat = { repeats: 'weekly' }) => {
        const teacherRef = teacher.id ? { id: teacher.id } : { name: teacher.name };
        const key = nameKey(teacher.name);
        const list = wanted.get(key) ?? [];
        for (const weekday of days) {
            const block = { teacher: teacherRef, kind, room: roomRef, weekday, start: times[0], end: times[1], ...repeatPart(repeat) };
            const dup = list.find((x) => sameBlock(x.block, block));
            if (dup) {
                if (dup.row !== r.row || dup.section !== r.section) {
                    const k = `${r.section.title}|${r.row}|${dup.section.title}|${dup.row}`;
                    const said = repeats.get(k) ?? { r, dup, days: new Set() };
                    said.days.add(weekday);
                    repeats.set(k, said);
                }
                continue;
            }
            list.push({ row: r.row, block, section: r.section, name: teacher.name, source });
        }
        wanted.set(key, list);
    };
    const rosterRows = rosterSources.map((source) => ({ source, items: resolveRoster(ctx, source) }));
    for (const source of sources) {
        const twelve = rowsOf(source).some((r) => /\d\s*[ap]\.?m?\.?$/i.test(r.text('start')) || /\d\s*[ap]\.?m?\.?$/i.test(r.text('end')));
        for (const r of rowsOf(source)) {
            if (isExample(r, 'teacher')) continue;
            const name = r.text('teacher');
            if (!name) {
                problem(r.section, r.row, `no ${ctx.w('teacher')} name, so it was skipped.`);
                continue;
            }
            const teacher = ctx.teachers.get(nameKey(name));
            if (!teacher) {
                notFound(ctx, r, 'teachers', name);
                continue;
            }
            // IMPORT-37: how it repeats; a block on chosen dates has no days.
            const repeat = repeatOfRow(ctx, r);
            if (!repeat) continue;
            const days = repeat.repeats === 'dates' ? [null] : weekdaysOf(r.get('days'));
            if (!days) {
                problem(r.section, r.row, `"${r.text('days')}" isn't a day Kvell can read. Write a day such as Monday, or days such as Monday to Friday.`);
                continue;
            }
            const kind = kindOf(ctx, r);
            if (kind === undefined && r.text('kind')) continue;
            if (!kind) {
                problem(r.section, r.row, `say what it is (${ctx.w('room')}, ${ctx.w('break')}, ${ctx.w('planning')}, on shift or available), or name a ${ctx.w('room')}.`);
                continue;
            }
            /** @type {Ref | null | undefined} */
            let room = null;
            if (kind === 'room') {
                room = ctx.rooms.get(nameKey(r.text('room'))) ?? ctx.roomAlias.get(nameKey(r.text('room')));
                if (!r.text('room')) {
                    problem(r.section, r.row, `a ${ctx.w('room')} block needs a ${ctx.w('room')}.`);
                    continue;
                }
                if (!room) {
                    notFound(ctx, r, 'rooms', r.text('room'));
                    continue;
                }
            } else if (r.text('room')) problem(r.section, r.row, `${kind === 'available' ? 'availability' : `a ${KIND_SAID(ctx, kind)}`} isn't in a ${ctx.w('room')}, so Kvell left out "${r.text('room')}".`);
            const times = timesOf(ctx, r, twelve, [['start', 'Starts'], ['end', 'Ends']], {
                bad: (key, label) => (r.text(key) ? `"${r.text(key)}" isn't a time. Write it like 7:30 AM.` : `${label} is empty.`),
                ask: (key, label) => `${label} "${r.text(key)}" on the ${r.section.title} sheet: morning or evening?`,
                offMark: `times must be on 5-minute marks (7:30, not 7:32).`,
                order: `it must end after it starts.`
            });
            if (!times) continue;
            place(r, teacher, days, kind, room ? (room.id ? { id: room.id } : { name: room.name }) : null, times, 'file', repeat);
        }
    }
    /** @type {(teacher: Ref) => UsualBlock[]} */
    const heldOf = (teacher) => (teacher.id ? blocks.filter((b) => b.teacherId === teacher.id && current(b)) : []);
    for (const { source, items } of rosterRows) placeRoster(ctx, source, items, place, heldOf, wanted);
    for (const { r, dup, days } of repeats.values()) {
        const one = days.size === 1;
        problem(r.section, r.row, `${daysPhrase([...days])} ${one ? 'repeats' : 'repeat'} ${dup.section === r.section ? '' : `${dup.section.title}, `}row ${dup.row}, so Kvell used ${one ? 'it' : 'them'} once.`);
    }
    for (const list of wanted.values()) {
        if (!list.length) continue;
        const teacherId = list[0].block.teacher.id;
        const held = teacherId ? blocks.filter((b) => b.teacherId === teacherId && current(b)) : [];
        /** @type {(b: UsualBlock) => boolean} */
        const inFile = (b) => list.some((x) => sameBlock(x.block, heldBlock(b)));
        const fresh = list.filter((x) => !held.some((b) => sameBlock(x.block, heldBlock(b))));
        /** @type {(x: Wanted) => string} */
        const hoursSaid = (x) => (x.source === 'room' ? ` (the ${ctx.w('room')}'s hours)` : x.source === 'center' ? ` (the ${ctx.w('center')}'s hours)` : '');
        /** @type {(x: Wanted) => string} */
        const said = (x) => `${KIND_SAID(ctx, x.block.kind, roomName(x.block.room))} ${clock(x.block.start)} to ${clock(x.block.end)}${hoursSaid(x)}${repeatWords(x.block, today)}`;
        byRow(list.filter((y) => !fresh.includes(y)), (x, days) => x.section.same.push({ row: x.row, text: `Row ${x.row}: ${x.name}'s ${days}, ${said(x)}` }));
        // Days where the file's week and Kvell's differ: use the file's from today on, keep both, or keep Kvell's.
        // A roster speaks only of rooms: the breaks and planning time Kvell holds are kept, never asked about (IMPORT-34).
        const rosterOnly = list.every((x) => x.section.kind === 'roster');
        // Availability is not a room either (R37). A block on chosen dates is on its own "day" (IMPORT-37).
        const against = rosterOnly ? held.filter((b) => !['break', 'planning', 'available'].includes(b.kind)) : held;
        const daysDiffer = [...new Set(fresh.map((x) => x.block.weekday))].filter((d) => against.some((b) => dayOf(b) === d && !inFile(b)));
        /** @type {string | undefined} */
        let answer = 'add';
        if (daysDiffer.length) {
            // A roster's question shows both weeks, and says which times are the room's or center's hours (IMPORT-34).
            /** @type {(items: string[]) => string} */
            const shown = (items) => [...new Set(items)].join('; ');
            const detail = fresh.some((x) => x.section.kind === 'roster')
                ? ` The file: ${shown(fresh.filter((x) => daysDiffer.includes(x.block.weekday)).map(said))}. Now: ${shown(against.filter((b) => daysDiffer.includes(dayOf(b)) && !inFile(b)).map((b) => `${KIND_SAID(ctx, b.kind, roomName(b.roomId ? { id: b.roomId } : null))} ${clock(b.start)} to ${clock(b.end)}${repeatWords(heldBlock(b), today)}`))}.`
                : '';
            answer = ask(
                ctx,
                `week:${teacherId}`,
                `The file has a different ${ctx.w('usualSchedule')} for ${list[0].name} on ${daysPhrase(daysDiffer)}.${detail} Which one is right?`,
                [
                    { value: 'replace', label: `The file's, starting ${on === today ? 'today' : shortDate(on, today)}` },
                    { value: 'add', label: 'Both' },
                    { value: 'keep', label: 'The current one' }
                ],
                list[0].row,
                list[0].section
            );
            if (answer === undefined) continue;
        }
        const kept = fresh.filter((x) => answer === 'keep' && daysDiffer.includes(x.block.weekday));
        byRow(kept, (x, days) => x.section.same.push({ row: x.row, text: `Row ${x.row}: ${x.name}'s ${days}` }));
        const adding = fresh.filter((x) => !kept.includes(x));
        for (const x of adding) ctx.plan.steps.blocks.push({ ...fromRow(x.section, x.row), block: x.block });
        byRow(adding, (x, days) => x.section.adds.push({ row: x.row, text: `Row ${x.row}: add ${x.name}'s ${days}, ${said(x)}.` }));
        if (answer !== 'replace') continue;
        for (const b of against.filter((h) => daysDiffer.includes(dayOf(h)) && !inFile(h))) {
            ctx.plan.steps.ends.push({ ...fromRow(list[0].section, list[0].row), block: b });
            list[0].section.changes.push({ row: list[0].row, text: `Row ${list[0].row}: ${list[0].name}'s ${daysPhrase([dayOf(b)])} ${KIND_SAID(ctx, b.kind, roomName(b.roomId ? { id: b.roomId } : null))} ${clock(b.start)} to ${clock(b.end)}${repeatWords(heldBlock(b), today)} ${b.effectiveFrom && b.effectiveFrom >= on ? 'is removed' : on === today ? 'ends yesterday' : `ends on ${shortDate(dayBefore(on), today)}`}.` });
        }
    }
    // A roster's row says its teacher and its placement together, in row order: an unchanged teacher
    // is said only when the row says nothing else.
    for (const { section } of rosterSources) {
        const said = new Set([...section.adds, ...section.changes, ...section.same.filter((x) => !x.record)].map((x) => x.row));
        section.same = section.same.filter((x) => !x.record || !said.has(x.row));
        // The four lists of a section, each a line with its place, so lines of one row keep their order; every line
        // of a roster's sheet has its row (only a sheet skipped whole has a line with none, and it is never read).
        for (const k of /** @type {const} */ (['adds', 'changes', 'same', 'problems'])) section[k] = section[k].map((x, i) => /** @type {[Line, number]} */ ([x, i])).sort((a, b) => /** @type {number} */ (a[0].row) - /** @type {number} */ (b[0].row) || a[1] - b[1]).map(([x]) => x);
    }
}

/**
 * A roster's rows, read before anything is placed (IMPORT-33, IMPORT-35): each row's teacher, its
 * room (asked about when Kvell won't have it) and the days it gives. A row with no room places
 * nobody: a substitute needs no usual week (TEACH-50); anyone else is said.
 * @param {Ctx} ctx
 * @param {Source} source
 * @returns {RosterItem[]}
 */
function resolveRoster(ctx, source) {
    /** @type {RosterItem[]} */
    const items = [];
    for (const r of rowsOf(source).filter((x) => x.text('name') && !isExampleText(x.text('name')))) {
        const name = r.text('name');
        const teacher = ctx.teachers.get(nameKey(name));
        if (!teacher) {
            // Its own row was already said (no role, a name too long) or waits; a later row of the same teacher says why.
            const first = ctx.inFile.teachers.get(nameKey(name));
            if (first && first.section === r.section && first.row === r.row) {
                if (first.section.waiting.includes(r.row) && !r.section.waiting.includes(r.row)) r.section.waiting.push(r.row);
            } else notFound(ctx, r, 'teachers', name);
            continue;
        }
        if (!r.text('room')) {
            // A teacher with no role is neither.
            if (!/** @type {(string | undefined)[]} */ (['substitute', 'admin']).includes(teacherRole(ctx, teacher))) problem(r.section, r.row, `no ${ctx.w('room')}, so ${teacher.name} isn't placed.`);
            continue;
        }
        const room = rosterRoom(ctx, r, r.text('room'));
        if (!room || room.skip) continue;
        // IMPORT-37: how it repeats; a block on chosen dates has no days.
        const repeat = repeatOfRow(ctx, r);
        if (!repeat) continue;
        /** @type {(number | null)[] | null} */
        let days = repeat.repeats === 'dates' ? [null] : null;
        if (!days && r.text('days')) {
            days = weekdaysOf(r.get('days'));
            if (!days) {
                problem(r.section, r.row, `"${r.text('days')}" isn't a day Kvell can read. Write a day such as Monday, or days such as Monday to Friday.`);
                continue;
            }
        }
        // Its section, row and room as written are given by placeRoster before it compares rows.
        items.push(/** @type {RosterItem} */ ({ r, teacher, room, days, repeat }));
    }
    return items;
}

/**
 * A roster's placements (IMPORT-34). Each row places its teacher in its room on its days and times.
 * What the row leaves out is filled only where Kvell holds nothing for that teacher in that room:
 * - no days: the days Kvell already has them in that room, else the center's open weekdays;
 * - no times on a day Kvell already has them in that room: those blocks, so the row is the same;
 *   otherwise the room's own hours (R24), else the center's, said as such.
 * Times outside the room's or center's hours, and days the center is closed, are placed as the usual
 * week's are, with a warning (D39, R11). A teacher's rows that would put them in two places at once,
 * on the roster or against the usual week in the same file, are not placed, said in one line. A
 * substitute given a room is placed as asked.
 * @param {Ctx} ctx
 * @param {Source} source
 * @param {RosterItem[]} items
 * @param {Place} place
 * @param {(teacher: Ref) => UsualBlock[]} heldOf
 * @param {Map<string, Wanted[]>} wanted
 */
function placeRoster(ctx, source, items, place, heldOf, wanted) {
    const center = ctx.data.center ?? {};
    const open = openWeekdays(center);
    const room = ctx.w('room');
    const twelve = items.some(({ r }) => /\d\s*[ap]\.?m?\.?$/i.test(r.text('start')) || /\d\s*[ap]\.?m?\.?$/i.test(r.text('end')));
    /** @type {number[]} */
    const noHours = [];
    /** @type {Map<string, Candidate[]>} */
    const candidates = new Map(); // teacher key -> [{ item, weekday, start, end, source, room }]
    for (const item of items) {
        const { r, teacher } = item;
        const inRoom = item.room.ref.id
            ? heldOf(teacher)
                  .filter((b) => b.kind === 'room' && b.roomId === item.room.ref.id && hhmm(b.start) && hhmm(b.end))
                  // The filter just above kept only blocks whose times read as times.
                  .map((b) => ({ weekday: dayOf(b), start: /** @type {TimeText} */ (hhmm(b.start)), end: /** @type {TimeText} */ (hhmm(b.end)) }))
            : [];
        const heldDays = [...new Set(inRoom.map((b) => b.weekday).filter((d) => d !== null))].sort();
        item.daysFrom = item.days ? 'file' : heldDays.length ? 'kvell' : 'open';
        const days = item.days ?? (heldDays.length ? heldDays : open);
        const given = fileTimes(ctx, r, twelve);
        if (!given) continue;
        const own = item.room.hours.open || item.room.hours.close;
        const hours = { start: hhmm(item.room.hours.open || center.openTime), end: hhmm(item.room.hours.close || center.closeTime) };
        const whose = own ? `the ${room}` : `the ${ctx.w('center')}`;
        /** @type {Candidate[]} */
        const mine = [];
        let refused = false;
        /** @type {{ start: TimeText, end: TimeText } | null} */
        let outside = null;
        for (const weekday of days) {
            const heldDay = inRoom.filter((b) => b.weekday === weekday).sort((a, b) => a.start.localeCompare(b.start));
            if (!given.start && !given.end && heldDay.length) {
                for (const b of heldDay) mine.push({ item, weekday, start: b.start, end: b.end, source: 'kvell', room: item.room.ref, repeat: item.repeat });
                continue;
            }
            const fill = heldDay.length ? { start: heldDay[0].start, end: heldDay[heldDay.length - 1].end } : hours;
            const start = given.start ?? fill.start;
            const end = given.end ?? fill.end;
            if (!start || !end) {
                if (!noHours.includes(r.row)) noHours.push(r.row);
                continue;
            }
            const from = given.start && given.end ? 'file' : heldDay.length ? 'kvell' : own ? 'room' : 'center';
            if (minutesOf(end) <= minutesOf(start)) {
                const why = !given.end
                    ? `it starts at ${clock(start)}, after ${heldDay.length ? 'their block there ends' : `${whose} closes`} at ${clock(end)}. Write the Ends.`
                    : !given.start
                      ? `it ends at ${clock(end)}, before ${heldDay.length ? 'their block there starts' : `${whose} opens`} at ${clock(start)}. Write the Starts.`
                      : 'it must end after it starts.';
                problem(r.section, r.row, why);
                refused = true;
                break;
            }
            if (!outside && (given.start || given.end) && hours.start && hours.end && (minutesOf(start) < minutesOf(hours.start) || minutesOf(end) > minutesOf(hours.end))) outside = { start, end };
            mine.push({ item, weekday, start, end, source: from, room: item.room.ref, repeat: item.repeat });
        }
        if (refused) continue;
        // Allowed, with a warning (D39): Kvell shows it as outside opening hours, or planned on a closed day.
        if (outside) problem(r.section, r.row, `${clock(outside.start)} to ${clock(outside.end)} is outside ${whose}'s hours (${clock(hours.start)} to ${clock(hours.end)}). It's placed; Kvell will show it as outside opening hours.`);
        // IMPORT-38: said once, one way: what is saved for a closed day places nobody until the center opens then.
        const closed = [...new Set(mine.map((x) => x.weekday))].filter((d) => d !== null && !open.includes(d));
        if (closed.length) problem(r.section, r.row, `the ${ctx.w('center')} is closed on ${daysPhrase(closed)}, so it is saved in their usual week and counts only if the ${ctx.w('center')} opens on ${closed.length === 1 ? 'that day' : 'those days'}.`);
        candidates.set(nameKey(teacher.name), [...(candidates.get(nameKey(teacher.name)) ?? []), ...mine]);
    }
    // Rows of one teacher that would put them in two places at once, on the roster or against the usual
    // week's rows in the same file (one week per teacher): the row with filled-in days or times gives way
    // (both, when each gave its own) on the days they meet only (IMPORT-38); said in one line, from what
    // each row took, and on a usual-week row giving way, at that row too.
    /** @type {(x: Involved) => string} */
    const label = (x) => (x.section === source.section ? `row ${x.row}` : `${x.section.title}, row ${x.row}`);
    /** @type {(ref: Ref | null | undefined) => string} */
    const roomOf = (ref) => ref?.name ?? (ctx.data.rooms ?? []).find((x) => x.id === ref?.id)?.name ?? '?';
    /** @type {(ref: Ref | null) => string} */
    const refKey = (ref) => ref?.id ?? `name:${nameKey(ref?.name)}`;
    // Two placements fall on one date (R36): the same weekday, every week, or the weeks or dates they share.
    /** @type {(x: Placement) => { weekday: number | null, repeats?: string, dates?: DateText[], weeks?: number[] }} */
    const asBlock = (x) => ({ weekday: x.weekday, ...repeatPart(x.repeat) });
    // blocksMeet reads only a block's weekday, repeat, dates and effective dates (records.rs, blocks_meet): asBlock
    // gives the first three, and a placement has no effective dates.
    /** @type {(a: Placement, b: Placement) => boolean} */
    const meet = (a, b) => (a.weekday === b.weekday && repeatKey(asBlock(a)) === repeatKey(asBlock(b))) || blocksMeet(/** @type {UsualBlock} */ (asBlock(a)), /** @type {UsualBlock} */ (asBlock(b)), ctx.data.center);
    for (const [key, list] of candidates) {
        // The usual week's room blocks for this teacher, each row as one item.
        /** @type {Map<string, WeekItem>} */
        const weekItems = new Map();
        const week = (wanted.get(key) ?? [])
            .filter((x) => x.block.kind === 'room')
            .map((x) => {
                const k = `${x.section.title}|${x.row}`;
                if (!weekItems.has(k)) weekItems.set(k, { section: x.section, row: x.row, teacher: list[0].item.teacher, roomSaid: roomOf(x.block.room), week: true });
                // Set just above.
                return { item: /** @type {WeekItem} */ (weekItems.get(k)), weekday: x.block.weekday, start: x.block.start, end: x.block.end, source: 'file', room: x.block.room, repeat: x.block, entry: x };
            });
        for (const x of list) Object.assign(x.item, { section: x.item.r.section, row: x.item.r.row, roomSaid: x.item.r.text('room') });
        /** @type {Placement[]} */
        const all = [...list, ...week];
        /** @type {[Placement, Placement][]} */
        const pairs = [];
        for (let i = 0; i < all.length; i++) {
            for (let j = i + 1; j < all.length; j++) {
                const [a, b] = [all[i], all[j]];
                if (a.item === b.item || (a.item.week && b.item.week) || !meet(a, b)) continue;
                if (refKey(a.room) === refKey(b.room) && a.start === b.start && a.end === b.end) continue;
                if (minutesOf(a.start) < minutesOf(b.end) && minutesOf(b.start) < minutesOf(a.end)) pairs.push([a, b]);
            }
        }
        // IMPORT-38: only the placements that meet give way, so one overlapping day leaves the row's other days placed.
        /** @type {Set<Placement>} */
        const dropped = new Set();
        for (const [a, b] of pairs) {
            const filled = [a, b].filter((x) => x.source !== 'file' || (!x.item.week && x.item.daysFrom !== 'file'));
            for (const x of filled.length ? filled : [a, b]) dropped.add(x);
        }
        if (pairs.length) {
            /** @type {(a: Involved, b: Involved) => number} */
            const byRowOrder = (a, b) => (a.section === b.section ? 0 : a.section === source.section ? -1 : 1) || a.row - b.row;
            const involved = [...new Set(pairs.flat().map((x) => x.item))].sort(byRowOrder);
            const out = [...new Set([...dropped].map((x) => x.item))].sort(byRowOrder);
            const oneSheet = involved.every((x) => x.section === source.section);
            /** @type {(xs: Involved[]) => string} */
            const said = (xs) => (oneSheet ? `${xs.length === 1 ? 'row' : 'rows'} ${andList(xs.map((x) => String(x.row)))}` : andList(xs.map(label)));
            // A row that gives way on some of its days only says which.
            /** @type {(x: Involved) => string} */
            const outDays = (x) => {
                const mineAll = all.filter((y) => y.item === x);
                const gone = mineAll.filter((y) => dropped.has(y));
                return gone.length < mineAll.length ? ` on ${daysPhrase(gone.map((y) => y.weekday))}` : '';
            };
            const outSaid = out.length === 1 ? `${said(out)} isn't placed${outDays(out[0])}` : out.every((x) => !outDays(x)) ? `${said(out)} aren't placed` : `${andList(out.map((x) => `${oneSheet ? `row ${x.row}` : label(x)}${outDays(x)}`))} aren't placed`;
            // What each filled-in row took, from what actually happened; rows that took the same, together.
            /** @type {Map<string, Involved[]>} */
            const tookBy = new Map();
            involved
                .filter((x) => !x.week)
                .forEach((x) => {
                    const sources = new Set(pairs.flat().filter((y) => y.item === x).map((y) => y.source));
                    /** @type {string[]} */
                    const parts = [];
                    if (x.daysFrom === 'open') parts.push(`every day the ${ctx.w('center')} is open`);
                    if (sources.has('kvell')) parts.push(`the times Kvell holds for them in ${x.roomSaid}`);
                    if (sources.has('room')) parts.push(`the ${room}'s hours`);
                    if (sources.has('center')) parts.push(`the ${ctx.w('center')}'s hours`);
                    if (parts.length) tookBy.set(andList(parts), [...(tookBy.get(andList(parts)) ?? []), x]);
                });
            const took = [...tookBy].map(([what, xs]) => `${said(xs)} took ${what}`);
            const head = said(involved);
            // IMPORT-38: both rows in one room are said as that room twice, never "Toddlers and Toddlers".
            const rooms = [...new Map(involved.map((x) => [nameKey(x.roomSaid), x.roomSaid])).values()];
            const where = rooms.length === 1 ? `in ${rooms[0]} twice, at overlapping times` : `in ${andList(rooms)} at the same time`;
            const name = list[0].item.teacher.name;
            source.section.problems.push({
                row: involved[0].section === source.section ? involved[0].row : list[0].item.row,
                text: `${head[0].toUpperCase()}${head.slice(1)}: ${name} would be ${where}${took.length ? ` (${took.join('; ')})` : ''}, so ${outSaid}. Add days or times to place them.`
            });
            // A usual-week row giving way is taken out of the teacher's week on those days, and said at its own row too (IMPORT-38).
            const outWeek = [...dropped].filter((x) => x.item.week);
            if (outWeek.length) wanted.set(key, (wanted.get(key) ?? []).filter((x) => !outWeek.some((w) => w.entry === x)));
            for (const x of out.filter((y) => y.week)) {
                const others = involved.filter((y) => y !== x && !y.week).map(label);
                problem(x.section, x.row, `not placed${outDays(x)}: ${name} would be ${where} with ${andList(others)} of the ${source.section.title} sheet. Add days or times to place them.`);
            }
        }
        // Each row's days with the same times go together, as the usual week's do.
        /** @type {Map<RosterItem, Candidate[]>} */
        const byItem = new Map();
        for (const x of list) if (!dropped.has(x)) byItem.set(x.item, [...(byItem.get(x.item) ?? []), x]);
        for (const [item, xs] of byItem) {
            /** @type {Map<string, Candidate[]>} */
            const groups = new Map();
            for (const x of xs) groups.set(`${x.start}|${x.end}|${x.source}`, [...(groups.get(`${x.start}|${x.end}|${x.source}`) ?? []), x]);
            for (const g of groups.values()) place(item.r, item.teacher, g.map((x) => x.weekday), 'room', item.room.ref, [g[0].start, g[0].end], g[0].source, item.repeat);
        }
    }
    if (noHours.length) {
        source.section.problems.push({
            row: noHours[0],
            text: `${noHours.length === 1 ? 'Row' : 'Rows'} ${noHours.join(', ')}: no times, and the ${ctx.w('center')} has no opening and closing times yet, so ${noHours.length === 1 ? 'this row places' : 'these rows place'} nobody. Write the Starts and Ends, or add the ${ctx.w('center')}'s hours in Setup and import the file again.`
        });
    }
}

/**
 * A time as HH:MM, however a part stores it ("7:00", "07:00:00.000"); null when it isn't one.
 * @param {unknown} t
 * @returns {TimeText | null}
 */
function hhmm(t) {
    if (!t) return null;
    const m = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?z?$/i.exec(String(t).trim());
    if (m) return Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
    return readTime(t, false).time ?? null;
}

/**
 * The times a roster's row gives, read as the usual week's are: { start, end } (either may be
 * undefined), or null with the problem said or waiting on a question.
 * @param {Ctx} ctx
 * @param {RowReader} r
 * @param {boolean} twelve
 * @returns {{ start?: TimeText, end?: TimeText } | null}
 */
function fileTimes(ctx, r, twelve) {
    /** @type {{ start?: TimeText, end?: TimeText }} */
    const out = {};
    for (const [key, label] of /** @type {['start' | 'end', string][]} */ ([['start', 'Starts'], ['end', 'Ends']])) {
        if (!r.text(key)) continue;
        const t = readTime(r.get(key), twelve, r.date1904);
        if (t.bad) {
            problem(r.section, r.row, `"${r.text(key)}" isn't a time. Write it like 7:30 AM.`);
            return null;
        }
        if (t.ask) {
            const answer = ask(ctx, `time:${r.section.key}:${key}:${r.text(key)}`, `${label} "${r.text(key)}" on the ${r.section.title} sheet: morning or evening?`, [{ value: t.ask.am, label: clock(t.ask.am) }, { value: t.ask.pm, label: clock(t.ask.pm) }], r.row, r.section);
            if (answer === undefined) return null;
            out[key] = answer;
        } else out[key] = t.time;
        // Set just above.
        if (offMark(/** @type {TimeText} */ (out[key]))) {
            problem(r.section, r.row, `times must be on 5-minute marks (7:30, not 7:32).`);
            return null;
        }
    }
    return out;
}

/**
 * How far apart two names are as a typo (letters added, dropped or changed, spaces and punctuation
 * ignored): the count, or null when they are too far apart to be one (more than 2, or more than a
 * third of the longer name). Rooms numbered or lettered differently ("Infants 1", "Infants 2"; "Toddlers A",
 * "Toddlers B") are two rooms, not a typo.
 * @param {string} a
 * @param {string} b
 * @returns {number | null}
 */
function typoDistance(a, b) {
    const x = a.replace(/[^\p{L}\p{N}]+/gu, '');
    const y = b.replace(/[^\p{L}\p{N}]+/gu, '');
    /** @type {(t: string) => string} */
    const numbers = (t) => t.replace(/\D+/g, ' ').trim();
    if (numbers(x) && numbers(y) && numbers(x) !== numbers(y)) return null;
    // "Toddlers A" and "Toddlers B": a last word of one or two letters or digits names a different room.
    /** @type {(t: string) => string} */
    const suffix = (t) => /\s([\p{L}\p{N}]{1,2})$/u.exec(t.trim())?.[1] ?? '';
    if (suffix(a) && suffix(b) && suffix(a) !== suffix(b)) return null;
    let prev = Array.from({ length: y.length + 1 }, (v, j) => j);
    for (let i = 1; i <= x.length; i++) {
        const next = [i];
        for (let j = 1; j <= y.length; j++) next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
        prev = next;
    }
    const d = prev[y.length];
    return d <= 2 && d * 3 <= Math.max(x.length, y.length) ? d : null;
}

/**
 * A teacher's role: the file's, else the one Kvell holds.
 * @param {Ctx} ctx
 * @param {Ref} teacher
 * @returns {string | undefined}
 */
function teacherRole(ctx, teacher) {
    const step = ctx.plan.steps.teachers.find((s) => (teacher.id ? s.record.id === teacher.id : nameKey(s.record.name) === nameKey(teacher.name)));
    return step?.record.role ?? (ctx.data.teachers ?? []).find((t) => t.id === teacher.id)?.role;
}

/**
 * The room a roster's row names (IMPORT-35): { ref, hours } for one Kvell holds or the file adds;
 * otherwise a question, never a guess: add it as a new room (asking its children and, when the
 * center has any, its age group), it is one Kvell holds (a typo), or leave it out ({ skip }: its rows'
 * teachers are added without being placed there). Undefined while it waits. Each answer holds for
 * every row naming that room.
 * @param {Ctx} ctx
 * @param {RowReader} r
 * @param {string} name
 * @returns {RosterRoom | undefined}
 */
function rosterRoom(ctx, r, name) {
    const key = nameKey(name);
    /** @type {(ref: Ref) => { open: TimeText | null, close: TimeText | null }} */
    const hoursOf = (ref) => {
        const held = ref.id ? (ctx.data.rooms ?? []).find((x) => x.id === ref.id) : null;
        return { open: held?.openTime || null, close: held?.closeTime || null };
    };
    /** @type {(x: Ref) => Ref} */
    const refOf = (x) => (x.id ? { id: x.id } : { name: x.name });
    const found = ctx.rooms.get(key);
    if (found && !ctx.rosterRooms.has(key)) return { ref: refOf(found), hours: hoursOf(found) };
    // A room the file's Rooms sheet adds but couldn't (or waits on a question): said as the usual week says it.
    if (!found && ctx.inFile.rooms.has(key)) {
        notFound(ctx, r, 'rooms', name);
        return undefined;
    }
    const room = ctx.w('room');
    if (lengthOf(name) > 80) {
        problem(r.section, r.row, `the ${room} name is longer than 80 characters, so it isn't placed.`);
        return undefined;
    }
    if (!ctx.rosterRoomRow.has(key)) ctx.rosterRoomRow.set(key, r);
    // Only the rooms it could be a typo of are offered (at most three, the closest first), not every room.
    const others = [...ctx.rooms.values()]
        .filter((x) => nameKey(x.name) !== key)
        .map((x) => ({ ...x, apart: typoDistance(key, nameKey(x.name)) }))
        .filter((x) => x.apart !== null)
        // Those too far apart were just left out; a room Kvell holds has a name (Salesforce's Name is required), and
        // one the file adds is named by its row.
        .sort((a, b) => /** @type {number} */ (a.apart) - /** @type {number} */ (b.apart) || byName(/** @type {string} */ (a.name), /** @type {string} */ (b.name)))
        .slice(0, 3);
    const answer = ask(
        ctx,
        `roster-room:${key}`,
        `"${name}" isn't one of your ${ctx.w('rooms')}. What is it?`,
        [
            { value: 'new', label: `A new ${room}: add it` },
            ...others.map((x) => ({ value: `is:${x.id ?? nameKey(x.name)}`, label: `It's ${x.name}` })),
            { value: 'skip', label: `Leave it out: add the ${ctx.w('teachers')} without placing them there` }
        ],
        r.row,
        r.section
    );
    if (answer === undefined) return undefined;
    if (answer === 'skip') {
        r.section.same.push({ row: r.row, text: `Row ${r.row}: not placed in "${name}", as you chose.` });
        return { skip: true };
    }
    if (answer !== 'new') {
        // IMPORT-35: the answer holds for every row naming the room, so it is found among every room, not only the
        // three closest to this row: a room the file adds on a row in between can be closer than the one chosen.
        // Any room once offered stays among them (a room is never taken out of ctx.rooms), so it is found.
        const x = /** @type {Ref} */ ([...ctx.rooms.values()].find((o) => `is:${o.id ?? nameKey(o.name)}` === answer));
        ctx.roomAlias.set(key, x);
        return { ref: refOf(x), hours: hoursOf(x) };
    }
    // A new room needs its number of children; its age group is asked when the center has any.
    const children = ask(ctx, `roster-room-children:${key}`, `How many children are in "${name}"? A new ${room} needs its number of children.`, 'number', r.row, r.section);
    const groups = [...ctx.groups.values()];
    /** @type {(g: Ref) => string} */
    const groupValue = (g) => g.id ?? `name:${nameKey(g.name)}`;
    const group = groups.length
        ? // An age group has a name: Salesforce's Name is required, and one the file adds is named by its row.
          ask(ctx, `roster-room-group:${key}`, `Which ${ctx.w('ageGroup')} is "${name}"?`, [...groups.map((g) => ({ value: groupValue(g), label: /** @type {string} */ (g.name) })), { value: 'none', label: `None for now (add one in ${Word('rooms', ctx.words)})` }], r.row, r.section)
        : 'none';
    if (children === undefined || group === undefined) return undefined;
    if (!ctx.rosterRooms.has(key)) {
        const g = groups.find((x) => groupValue(x) === group);
        const orders = [...(ctx.data.rooms ?? []), ...ctx.plan.steps.rooms.map((x) => x.record)].map((x) => Number(x.displayOrder) || 0);
        const record = { name, childCount: children, displayOrder: Math.min(9999, Math.max(0, ...orders) + 1), active: true, napStart: null, napEnd: null };
        ctx.plan.steps.rooms.push({ ...fromRow(r.section, r.row), record, groups: g ? [refOf(g)] : [] });
        ctx.rooms.set(key, { name });
        ctx.rosterRooms.set(key, name);
        r.section.adds.push({ row: r.row, text: `Row ${r.row}: add the ${room} ${name}${g ? `, ${g.name}` : ''}, ${children} children.` });
        if (!g) problem(r.section, r.row, `"${name}" has no ${ctx.w('ageGroup')}. Add one in ${Word('rooms', ctx.words)}.`);
    }
    return { ref: { name: ctx.rosterRooms.get(key) }, hours: { open: null, close: null } };
}

/**
 * A block Kvell holds, in the shape of one read from the file, to compare them.
 * @param {UsualBlock} b
 * @returns {FileBlock}
 */
function heldBlock(b) {
    return { teacher: { id: b.teacherId }, kind: b.kind, room: b.roomId ? { id: b.roomId } : null, weekday: dayOf(b), start: hhmm(b.start) ?? b.start, end: hhmm(b.end) ?? b.end, ...repeatPart(b) };
}

/**
 * A block's day: its weekday, or null for one on chosen dates, which has none (IMPORT-37).
 * @param {{ repeats?: string | null, weekday?: number | null }} b
 * @returns {number | null}
 */
function dayOf(b) {
    // Any other block has its weekday. In Salesforce the Weekday picklist and the Weekday_Needed rule keep it one of
    // the seven days, so kvellRecords' weekdayNumber gives a number; it passes text it doesn't know through as it is,
    // so a weekday that isn't a day can arrive as text, which this cast doesn't say (it then matches no day here).
    return b.repeats === 'dates' ? null : /** @type {number | null} */ (b.weekday);
}

/**
 * IMPORT-37: what a repeat adds to a block: nothing for every week; the chosen dates; any other repeat as it is.
 * IMPORT-43 (R45): a weekly block in some weeks of the cycle, its weeks.
 * @param {{ repeats?: string | null, dates?: unknown, weeks?: unknown } | null | undefined} x
 * @returns {{ repeats?: string, dates?: DateText[], weeks?: number[] }}
 */
function repeatPart(x) {
    if (!x?.repeats || x.repeats === 'weekly') {
        const weeks = Array.isArray(x?.weeks) ? x.weeks : typeof x?.weeks === 'string' ? x.weeks.split(/[\s,;]+/).filter(Boolean) : [];
        return weeks.length ? { weeks: /** @type {number[]} */ ([...new Set(weeks.map(Number))].sort((a, b) => a - b)) } : {};
    }
    // A block's dates are text: read from the file as dates, or as Kvell holds them (R36).
    if (x.repeats === 'dates') return { repeats: 'dates', dates: /** @type {DateText[]} */ ([...new Set(splitDates(x.dates))].sort()) };
    return { repeats: x.repeats };
}

// The rules read only its repeat and dates (records.rs, repeat_landing); its weekday is passed along unread.
/**
 * A block's repeat as one value, to compare two blocks: by the dates it lands on, not as typed (R36).
 * @type {(b: { weekday?: number | null, repeats?: string | null, dates?: unknown }) => string}
 */
const repeatKey = (b) => repeatLanding(/** @type {{ repeats?: string, dates?: DateText[] }} */ ({ weekday: b.weekday, ...repeatPart(b) }));

/**
 * One line per row for blocks alike but for their day: say(first, "Monday to Friday").
 * @param {Wanted[]} items
 * @param {(first: Wanted, days: string) => void} say
 */
function byRow(items, say) {
    /** @type {Map<string, Wanted[]>} */
    const groups = new Map();
    for (const x of items) {
        const key = `${x.row}|${x.block.kind}|${x.block.room?.id ?? x.block.room?.name ?? ''}|${x.block.start}|${x.block.end}|${JSON.stringify(repeatPart(x.block))}`;
        groups.set(key, [...(groups.get(key) ?? []), x]);
    }
    for (const g of groups.values()) say(g[0], daysPhrase(g.map((x) => x.block.weekday)));
}

/**
 * [1, 2, 3, 4, 5] as "Monday to Friday"; [1, 3] as "Monday and Wednesday"; null (a block on chosen dates) as "chosen dates".
 * @param {(number | null)[]} days
 * @returns {string}
 */
function daysPhrase(days) {
    const d = [...new Set(days)].filter((x) => x !== null).sort((a, b) => a - b);
    const names = d.map((x) => WEEKDAYS[x - 1]);
    if (days.includes(null)) names.push('chosen dates');
    if (d.length > 2 && d[d.length - 1] - d[0] === d.length - 1 && !days.includes(null)) return `${names[0]} to ${names[names.length - 1]}`;
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
}

/**
 * A usual-week row naming a teacher or room Kvell won't have: waiting with that row when it waits
 * on a question, refused with that row when it was left out, otherwise not found anywhere.
 * @param {Ctx} ctx
 * @param {RowReader} r
 * @param {'teachers' | 'rooms'} list
 * @param {string} name
 */
function notFound(ctx, r, list, name) {
    // A room a roster names is found the same way: the usual week waits on, or follows, its answer (IMPORT-35).
    const other = ctx.inFile[list].get(nameKey(name)) ?? (list === 'rooms' ? ctx.rosterRoomRow.get(nameKey(name)) : undefined);
    if (other && other.section.waiting.includes(other.row)) {
        if (!r.section.waiting.includes(r.row)) r.section.waiting.push(r.row);
        return;
    }
    if (other) problem(r.section, r.row, `skipped, because "${name}" wasn't added (${other.section.title}, row ${other.row}).`);
    else problem(r.section, r.row, `"${name}" isn't one of your ${ctx.w(list)}, so it was skipped.`);
}

/**
 * @param {FileBlock} a
 * @param {FileBlock} b
 * @returns {boolean}
 */
function sameBlock(a, b) {
    /** @type {(x: Ref | null) => string} */
    const ref = (x) => x?.id ?? (x?.name ? `name:${nameKey(x.name)}` : '');
    return ref(a.teacher) === ref(b.teacher) && a.kind === b.kind && ref(a.room) === ref(b.room) && a.weekday === b.weekday && a.start === b.start && a.end === b.end
        && repeatKey(a) === repeatKey(b);
}

// ---------- saving ----------

/** @type {{ ageGroups: 'ageGroups', rooms: 'rooms', teachers: 'teachers' }} */
const LISTS = { ageGroups: 'ageGroups', rooms: 'rooms', teachers: 'teachers' };

/**
 * A record the file added, found again by name in the records now held (never one held before the import).
 * @param {Plan} plan
 * @param {Records | null | undefined} data
 * @param {keyof ListRecord} list
 * @param {unknown} name
 * @returns {AgeGroup | Room | Teacher | undefined}
 */
function findNew(plan, data, list, name) {
    return (data?.[list] ?? []).find((x) => !plan.before[list].has(x.id) && nameKey(x.name) === nameKey(name));
}

/**
 * @param {Plan} plan
 * @param {Records | null | undefined} data
 * @param {keyof ListRecord} list
 * @param {Ref | null | undefined} ref
 * @returns {Id | null}
 */
function refId(plan, data, list, ref) {
    if (!ref) return null;
    return ref.id ?? findNew(plan, data, list, ref.name)?.id ?? null;
}

/**
 * The day before a date ("YYYY-MM-DD").
 * @param {DateText} date
 * @returns {DateText}
 */
function dayBefore(date) {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
}

/**
 * The changes one phase sends, with names resolved against the records now held: [{ type, kind,
 * record | id }], plus `skipped`: rows left out because something they need wasn't saved.
 * @param {Phase} phase
 * @param {Plan} plan
 * @param {Records | null | undefined} data
 * @returns {{ changes: Change[], skipped: number[] }}
 */
export function phaseChanges(phase, plan, data) {
    /** @type {Change[]} */
    const changes = [];
    /** @type {number[]} */
    const skipped = [];
    if (phase === 'ageGroups') for (const s of plan.steps.ageGroups) changes.push({ type: 'saveRecord', kind: 'ageGroup', record: s.record, row: s.row, from: s.from });
    if (phase === 'teachers') for (const s of plan.steps.teachers) changes.push({ type: 'saveRecord', kind: 'teacher', record: s.record, row: s.row, from: s.from });
    if (phase === 'rooms') {
        for (const s of plan.steps.rooms) {
            const record = { ...s.record };
            // Boolean leaves only the ids found.
            if (s.groups) record.ageGroupIds = /** @type {Id[]} */ (s.groups.map((g) => refId(plan, data, 'ageGroups', g)).filter(Boolean));
            changes.push({ type: 'saveRecord', kind: 'room', record, row: s.row, from: s.from });
        }
    }
    if (phase === 'blocks') {
        // A teacher's blocks go together, in one save (`together`): new ones saved without the old ones
        // ended would double-book them, and the file read again would find nothing to fix (IMPORT-11).
        /** @type {Map<Id, Change[]>} */
        const teachers = new Map();
        /** @type {(id: Id, change: Change) => void} */
        const push = (id, change) => teachers.set(id, [...(teachers.get(id) ?? []), { ...change, together: id }]);
        for (const s of plan.steps.blocks) {
            const teacherId = refId(plan, data, 'teachers', s.block.teacher);
            const roomId = refId(plan, data, 'rooms', s.block.room);
            if (!teacherId || (s.block.room && !roomId)) {
                skipped.push(s.row);
                continue;
            }
            push(teacherId, { type: 'saveRecord', kind: 'usualBlock', row: s.row, from: s.from, record: { teacherId, kind: s.block.kind, roomId: s.block.kind === 'room' ? roomId : null, weekday: s.block.weekday, start: s.block.start, end: s.block.end, effectiveFrom: plan.from ?? plan.today, effectiveUntil: null, ...repeatPart(s.block) } });
        }
        // Each teacher's blocks from the file first, then their old ones ended, so a refusal never leaves a day empty (as TEACH-9).
        for (const s of plan.steps.ends) {
            const on = plan.from ?? plan.today;
            if (s.block.effectiveFrom && s.block.effectiveFrom >= on) push(s.block.teacherId, { type: 'removeRecord', kind: 'usualBlock', id: s.block.id, row: s.row, from: s.from });
            else push(s.block.teacherId, { type: 'saveRecord', kind: 'usualBlock', row: s.row, from: s.from, record: { id: s.block.id, effectiveUntil: dayBefore(on) } });
        }
        changes.push(...[...teachers.values()].flat());
    }
    return { changes, skipped };
}

/**
 * How many of a phase's changes, from `first`, go in its next save: at most `most`, those that go together never parted (more than `most` of them go alone).
 * @param {Change[]} changes
 * @param {number} first
 * @param {number} most
 * @returns {number}
 */
export function partSize(changes, first, most) {
    let end = first;
    while (end < changes.length) {
        let next = end + 1;
        while (next < changes.length && changes[next].together !== undefined && changes[next].together === changes[end].together) next++;
        if (next - first > most && end > first) break;
        end = next;
    }
    return end - first;
}

/**
 * After a phase is answered: which of its rows the records now hold ({ saved, notSaved } as row
 * numbers). A new record is saved when one with its name arrived; a change when the records hold
 * its values; a block when the teacher holds one like it from today on; an ended block when it
 * ends (or is gone).
 * @param {Phase} phase
 * @param {Plan} plan
 * @param {Records | null | undefined} data
 * @param {Change[]} sent
 * @returns {{ saved: number[], notSaved: number[] }}
 */
export function phaseOutcome(phase, plan, data, sent) {
    /** @type {number[]} */
    const saved = [];
    /** @type {number[]} */
    const notSaved = [];
    for (const c of sent) {
        let ok;
        if (c.type === 'removeRecord') ok = !(data?.usualBlocks ?? []).some((b) => b.id === c.id);
        else if (c.kind === 'usualBlock' && c.record.id) ok = (data?.usualBlocks ?? []).some((b) => b.id === c.record.id && b.effectiveUntil === c.record.effectiveUntil);
        else if (c.kind === 'usualBlock') ok = (data?.usualBlocks ?? []).some((b) => !plan.before.blocks.has(b.id) && b.teacherId === c.record.teacherId && b.kind === c.record.kind && (b.roomId ?? null) === (c.record.roomId ?? null) && dayOf(b) === c.record.weekday && b.start === c.record.start && b.end === c.record.end && repeatKey(b) === repeatKey(c.record) && (!b.effectiveUntil || b.effectiveUntil >= (plan.from ?? plan.today)));
        else {
            // Only a phase of records sends a record that isn't a usual block.
            const list = data?.[LISTS[/** @type {keyof ListRecord} */ (phase)]] ?? [];
            // Only a phase of records sends a record that isn't a usual block.
            const held = c.record.id ? list.find((x) => x.id === c.record.id) : findNew(plan, data, LISTS[/** @type {keyof ListRecord} */ (phase)], c.record.name);
            const { ageGroupIds, ...fields } = c.record;
            // Boolean(held) has said there is one, read by each field sent; only a room's change sends its age groups.
            ok = Boolean(held) && Object.entries(fields).every(([k, v]) => k === 'id' || (/** @type {Fields} */ (held)[k] ?? null) === (v ?? null)) && (!ageGroupIds || [...(/** @type {Room} */ (held).ageGroupIds ?? [])].sort().join() === [...ageGroupIds].sort().join());
        }
        (ok ? saved : notSaved).push(c.row);
    }
    return { saved, notSaved };
}

/**
 * Phase names for the admin, in the center's words.
 * @param {Phase} phase
 * @param {CenterWords} words
 * @returns {string}
 */
export function phaseLabel(phase, words) {
    return { ageGroups: Word('ageGroups', words), rooms: `${Word('rooms', words)} and their ${word('ageGroups', words)}`, teachers: Word('teachers', words), blocks: `${Word('usualSchedule', words)} blocks` }[phase];
}

/**
 * The plan's sections in reading order: age groups, rooms, teachers, a roster, usual week, each sheet's file and name.
 * @param {Plan} plan
 * @returns {Section[]}
 */
export function sortedSections(plan) {
    const order = ['ageGroups', 'rooms', 'teachers', 'roster', 'usualWeek'];
    return [...plan.sections].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || byName(a.key, b.key));
}
