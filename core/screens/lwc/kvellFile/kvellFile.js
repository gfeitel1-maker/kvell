// @ts-check
/** @import { Id, Records } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { aWord } from 'c/kvellWords';
import { toCenterData, toRecordFields } from 'c/kvellRecords';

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
 * @typedef {'ageGroups' | 'rooms' | 'teachers' | 'requests' | 'usualBlocks' | 'absences' | 'programs' | 'programDays' | 'covers' | 'specialDays' | 'overrides' | 'messages' | 'messageTemplates' | 'calendarEvents'} ListName
 *   a list of records in a file (LISTS)
 * @typedef {'centers' | 'roomAgeGroups' | 'specialDayRooms' | 'changes' | Exclude<ListName, 'specialDays'> | 'specialDays'} ReadName
 *   a list Salesforce is asked for (READ)
 * @typedef {{ [field: string]: unknown }} Fields a record's fields, unchecked
 * @typedef {Fields & { ref: string, name?: unknown, label?: unknown, teacherId?: unknown, roomId?: unknown, date?: unknown, added?: unknown, replacesId?: unknown, status?: unknown, child?: unknown }} FileRecord
 *   a record in a file: its name there (`ref`), checked to be text; the fields read here by name, none checked
 *   but its references (blank, or a ref in the list each names)
 * @typedef {{ center: Fields, words?: unknown } & Record<ListName, FileRecord[]>} FileRecords
 *   a file's records, list by list: readFile checks each list is records with refs, and not the words
 * @typedef {Partial<Record<string, number>>} Counts how many records each list holds
 * @typedef {{ kvellFile: number, id: unknown, savedAt?: unknown, location?: unknown, counts: Counts, records: FileRecords, history?: unknown[] }} KvellFile
 *   a file read: readFile checks `id` only as RegExp's test reads it (a number of 8 digits passes), and
 *   neither `savedAt` nor `location`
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
 * @typedef {'text' | 'time' | 'date' | 'moment' | 'number' | 'yesNo' | 'weekday' | 'weekdays' | 'texts' | 'dates' | 'none'} FieldKind
 *   what a field in a file must be (FIELD_KINDS): a moment is a date and time; `none` is a field no Kvell file holds
 */

export const VERSION = 1;
const AT_ONCE = 200; // the most records one save brings in, as KvellDoor.FILL_LIMIT
const CHARACTERS_AT_ONCE = 300000; // and the most text

/**
 * What Salesforce is asked for, list by list (KvellFile.readPart).
 * @type {ReadName[]}
 */
const READ = [
    'centers', 'ageGroups', 'rooms', 'roomAgeGroups', 'teachers', 'requests', 'usualBlocks', 'absences', 'programs', 'programDays',
    'covers', 'specialDays', 'specialDayRooms', 'overrides', 'messages', 'messageTemplates', 'calendarEvents', 'changes'
];

/**
 * Each list of records in a file, in the order they are brought in, so a record's references are
 * always there first: its kind (kvellRecords), and which of its fields name a record of which list.
 * @type {ListDef[]}
 */
const LISTS = [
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
    { list: 'calendarEvents', kind: 'calendarEvent', refs: {}, named: 'An event of the school calendar', since: true }
];

/** Who made or sent a record, and when, is the vendor's to record as it is saved: kept in the file, not brought in (FILE-7). */
const KEPT_IN_FILE = new Set(['by', 'at', 'added', 'sentBy', 'editedByName']);
/** An address of this copy of Kvell's own: no use at another. */
const NOT_THE_CENTERS = ['id', 'specialDays', 'kvellEmail'];

/**
 * FILE-4: what each field the open writes must be, list by list, so a file is checked whole before
 * anything is saved and never stops part way. Blank is always fine. A choice (a role, a status) is
 * any text: a value Kvell doesn't name is written back as it was read. A weekday is its number.
 * A field not here isn't written.
 * @type {Record<'center' | ListName, Record<string, FieldKind>>}
 */
const FIELD_KINDS = {
    center: {
        name: 'text', openTime: 'time', closeTime: 'time', openWeekdays: 'weekdays', timeZone: 'text', absenceReasons: 'texts',
        channels: 'texts', defaultChannel: 'text', kvellEmail: 'text', setupDone: 'texts'
    },
    ageGroups: { name: 'text', childrenPerTeacher: 'number', napChildrenPerTeacher: 'number' },
    rooms: { name: 'text', displayOrder: 'number', active: 'yesNo', childCount: 'number', napStart: 'time', napEnd: 'time', openTime: 'time', closeTime: 'time' },
    teachers: { name: 'text', role: 'text', active: 'yesNo', inactiveFrom: 'date', qualifiedLead: 'yesNo', email: 'text', mobile: 'text', preferredChannel: 'text' },
    requests: {
        source: 'text', kind: 'text', reason: 'text', status: 'text', text: 'text', from: 'text', startDate: 'date', endDate: 'date',
        start: 'time', end: 'time', checked: 'yesNo', separate: 'yesNo'
    },
    usualBlocks: { kind: 'text', weekday: 'weekday', start: 'time', end: 'time', effectiveFrom: 'date', effectiveUntil: 'date', repeats: 'text', dates: 'dates' },
    absences: { date: 'date', start: 'time', end: 'time', reason: 'text' },
    programs: { name: 'text', active: 'yesNo', place: 'text', start: 'time', end: 'time', childCount: 'number', staffNeeded: 'number' },
    programDays: { date: 'date', repeatUntil: 'date', skippedDates: 'dates', start: 'time', end: 'time' },
    covers: { date: 'date', start: 'time', end: 'time' },
    specialDays: { label: 'text', date: 'date', closed: 'yesNo', openTime: 'time', closeTime: 'time', repeatUntil: 'date', skippedDates: 'dates', fromCalendar: 'text' },
    overrides: { date: 'date', start: 'time', end: 'time', note: 'text' },
    messages: {
        date: 'date', subject: 'text', body: 'text', kvellText: 'text', before: 'text', status: 'text', channel: 'text', kind: 'text',
        edited: 'yesNo', changedSinceEdit: 'yesNo', result: 'text', sentAt: 'moment', editedBy: 'none'
    },
    messageTemplates: { name: 'text', kind: 'text', subject: 'text', body: 'text', fields: 'texts' },
    calendarEvents: { name: 'text', key: 'text', first: 'date', last: 'date', eventPrint: 'text', datesPrint: 'text' }
};

/** @type {(v: unknown) => boolean} */
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
/** @type {(v: unknown) => boolean} */
const isWeekday = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7; // Monday is 1 (docs/data.md)
/** @type {Record<FieldKind, (v: unknown) => boolean>} */
const FITS = {
    text: (v) => typeof v === 'string',
    time: (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v),
    date: isDate,
    moment: (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) && !Number.isNaN(Date.parse(v)),
    number: (v) => typeof v === 'number' && Number.isFinite(v),
    yesNo: (v) => typeof v === 'boolean',
    weekday: isWeekday,
    weekdays: (v) => Array.isArray(v) && v.every(isWeekday),
    texts: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'),
    dates: (v) => Array.isArray(v) && v.every(isDate),
    none: () => false
};
/** @type {(record: Fields, kinds: Record<string, FieldKind>) => boolean} */
const fits = (record, kinds) => Object.entries(kinds).every(([key, kind]) => isBlank(record[key]) || FITS[kind](record[key]));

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
    // kvellRecords isn't typed yet: toCenterData gives the center (its special days among it), its
    // words and every other list, each record with its id (the cast).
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
 * The teacher's day as it was when a message began (MSG-2) names rooms and programs, which may have been removed since.
 * @param {unknown} text
 * @param {(ref: unknown) => unknown} name
 * @returns {string}
 */
function dayTranslated(text, name) {
    try {
        // A teacher's day as its message began, its pieces each with a room or rooms; JSON.parse reads
        // anything as text, and what isn't such a list throws and is caught below (the casts).
        return JSON.stringify(/** @type {{ roomId?: unknown, roomIds?: unknown[] }[]} */ (JSON.parse(/** @type {string} */ (text))).map((s) => ({ ...s, ...(s.roomId ? { roomId: name(s.roomId) } : {}), ...(s.roomIds ? { roomIds: s.roomIds.map(name) } : {}) })));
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
    if (!fits(center, FIELD_KINDS.center)) throw damaged();
    // The center's words: each renamed word as text (DATA-27).
    const { words } = records;
    if (!isBlank(words) && (typeof words !== 'object' || Array.isArray(words) || !Object.values(words).every((w) => typeof w === 'string'))) throw damaged();
    const lists = new Map();
    // Every name once in the whole file, as records are found by name when it opens: never one every
    // object has (constructor), the center's own, or one with a colon, as a link between two is named.
    const names = new Set(['center']);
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
        if (rows.some((r) => !fits(r, FIELD_KINDS[list]))) throw damaged();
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
    // FILE-11 (D163): a usual block's first date, kept by an older Kvell for a block every 2, 3 or 4 weeks, is
    // kept no longer; the block itself comes in as it was (its repeat too), shown for the admin to change.
    records.usualBlocks = records.usualBlocks.map((/** @type {Fields} */ b) => without(b, ['firstDate']));
    return { ...file, location: center.name, history: Array.isArray(file.history) ? file.history : [] };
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
        const { apiName, fields } = toRecordFields('center', full({ ...center, name, words: Object.keys(file.records.words ?? {}).length ? file.records.words : undefined }));
        const answer = await adapter.apply({ ...base, label: `Added ${name} from a Kvell file`, location: from, steps: [{ op: 'create', o: apiName, ref: 'center', fields, name }] });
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
        const rows = file.records[def.list];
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
    if (differs({ ...file.records.center, name }, data.center)) problems.push("The center's details aren't the same.");
    // A file's words aren't checked: differs reads the keys of whatever is there, as Object.keys does (the cast).
    if (differs(/** @type {Fields} */ (file.records.words ?? {}), data.words)) problems.push("The center's words aren't the same.");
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
            else if (differs(translated(def, r, (ref) => ids[/** @type {string} */ (ref)], (ref) => ids[/** @type {string} */ (ref)] ?? ref), without(found, ['id']))) problems.push(`${calledIn(def, r, file)} arrived, but isn't the same.`);
            else counts[def.list]++;
        }
        if (there.size) problems.push(`${there.size} more ${there.size === 1 ? 'record is' : 'records are'} there than in the file (${def.list}).`);
    }
    // Received here when the file was opened, so "tomorrow" in one now counts from that day.
    return { counts, problems, unread: file.records.requests.filter((r) => r.status === 'new').length };
}

// ---------- what a screen asks for ----------

/**
 * A file saved or opened as a screen asked (`asked`: { do: 'save', id } or { do: 'open', file, name }),
 * telling `show` how it goes: { doing: 'save' or 'open', done, total } while it does, then
 * { did: 'save', file } or { did: 'open', location, name, report }, or { did, error } in plain words.
 * Never throws. `at`: { location, words, savedAt, others }, of the location shown. `wordsOf(e)`: what a failure says.
 * @param {Adapter} adapter
 * @param {{ do: 'save', id: string } | { do: 'open', file: KvellFile, name: string }} asked
 * @param {{ location: Id, words?: CenterWords, savedAt: string, others?: readonly string[] }} at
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
            show({ did, file: await saveFile(adapter, at.location, { id: asked.id, savedAt: at.savedAt }, progress) });
            return;
        }
        const answer = await openFile(adapter, asked.file, { name: asked.name, words: at.words, from: at.location, others: at.others }, progress);
        show(answer.ok ? { did, location: answer.location, name: answer.name, report: answer.report } : { did, error: answer.message });
    } catch (e) {
        show({ did, error: e instanceof FileError ? e.message : wordsOf(e) });
    }
}
