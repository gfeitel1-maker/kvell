import { parseWords, word, aWord } from 'c/kvellWords';
import { spoken } from 'c/kvellGrid';
import { placeName, coverPlaceId } from 'c/coveragePlaces';

/**
 * Salesforce records to the center data the coverage rules take (docs/data.md, "Rules input").
 * The one place that knows Kvell's object and field names, picklist values and how Salesforce
 * sends times. Plain JavaScript with no Apex import, so it's tested without an org; the Apex
 * loader only queries.
 *
 * Nothing is dropped or fixed here: an odd value passes through as it came, so the rules show it
 * as a problem (a weekday that isn't a day, a time with seconds, two records with one id).
 */

const WEEKDAYS = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6, Sunday: 7 };
const KINDS = { Room: 'room', Break: 'break', Planning: 'planning', 'On Shift': 'onShift' };
const ROLES = { Lead: 'lead', Assistant: 'assistant', Float: 'float', Substitute: 'substitute' };
const SOURCES = { Email: 'email', Paste: 'paste', Upload: 'upload', Form: 'form' };
// A request's old kinds, from before it held one of the center's own reasons (D99). `kind` still reads
// them for the screens not moved to `reason` yet; `reason` is the field as it is (DATA-28).
const REQUEST_KINDS = { Sick: 'sick', Vacation: 'vacation', Other: 'other' };
const STATUSES = { New: 'new', Accepted: 'accepted', 'Set aside': 'setAside', Replaced: 'replaced' };
// Messages to teachers (R18, R19): the channel picklists' values, and a message's status and kind.
const CHANNELS = { 'Salesforce Email': 'email', Copy: 'copy', Outlook: 'outlook', Vonage: 'vonage', Teams: 'teams' };
const MESSAGE_STATUSES = { Draft: 'draft', Sent: 'sent', Failed: 'failed', Discarded: 'discarded' };
const MESSAGE_KINDS = { New: 'new', Update: 'update' };

/**
 * raw: the record lists as the Apex loader returns them:
 * { centers, ageGroups, rooms, roomAgeGroups, teachers, usualBlocks, absences, covers,
 *   specialDays, specialDayRooms, overrides, programs, programDays }. Any list may be missing.
 * Returns { center, ageGroups, rooms, teachers, usualBlocks, absences, covers, overrides, programs,
 * programDays, words }.
 * Daily child counts are never read (R26, D92): Salesforce keeps any there are, unused (DATA-26).
 * With more than one center record, the first by id is used (docs/data.md).
 */
export function toCenterData(raw = {}) {
    const list = (key) => raw[key] ?? [];
    const center = [...list('centers')].sort((a, b) => (a.Id < b.Id ? -1 : a.Id > b.Id ? 1 : 0))[0] ?? {};
    const linked = (links, parentField, childField, parentId) =>
        links.filter((l) => l[parentField] === parentId).map((l) => l[childField]);
    return {
        center: {
            id: center.Id,
            name: center.Name,
            absenceReasons: (center.Absence_Reasons__c ?? '').split('\n').map((r) => r.trim()).filter(Boolean),
            openTime: wallClock(center.Open_Time__c),
            closeTime: wallClock(center.Close_Time__c),
            openWeekdays: center.Open_Weekdays__c ? center.Open_Weekdays__c.split(';').map(weekdayNumber) : undefined,
            timeZone: center.Time_Zone__c,
            // How the center sends messages to teachers (D29, R19), and the one used when a teacher's own isn't set up.
            channels: center.Channels__c ? center.Channels__c.split(';').map((c) => CHANNELS[c] ?? c) : [],
            defaultChannel: CHANNELS[center.Default_Channel__c] ?? center.Default_Channel__c ?? null,
            // Kvell's own email address, typed in Setup, so Time off can show where to forward (ACCESS-36, LEAVE-61).
            kvellEmail: center.Kvell_Email__c,
            specialDays: list('specialDays').map((d) => ({
                id: d.Id,
                date: d.Date__c,
                label: d.Name,
                closed: Boolean(d.Closed__c),
                openTime: wallClock(d.Open_Time__c),
                closeTime: wallClock(d.Close_Time__c),
                // R23, DATA-25: it repeats every week on its weekday until this date, except the days taken off it.
                repeatUntil: d.Repeat_Until__c ?? null,
                skippedDates: datesOf(d.Skipped_Dates__c),
                roomIds: linked(list('specialDayRooms'), 'Special_Day__c', 'Room__c', d.Id)
            }))
        },
        words: parseWords(center.Words__c),
        ageGroups: list('ageGroups').map((g) => ({
            id: g.Id,
            name: g.Name,
            childrenPerTeacher: g.Children_Per_Teacher__c,
            napChildrenPerTeacher: g.Nap_Children_Per_Teacher__c
        })),
        rooms: list('rooms').map((r) => ({
            id: r.Id,
            name: r.Name,
            displayOrder: r.Display_Order__c,
            active: r.Active__c,
            childCount: r.Child_Count__c,
            napStart: wallClock(r.Nap_Start__c),
            napEnd: wallClock(r.Nap_End__c),
            // R24, DATA-25: its own hours; blank means the center's.
            openTime: wallClock(r.Open_Time__c),
            closeTime: wallClock(r.Close_Time__c),
            ageGroupIds: linked(list('roomAgeGroups'), 'Room__c', 'Age_Group__c', r.Id)
        })),
        teachers: list('teachers').map((t) => ({
            id: t.Id,
            name: t.Name,
            role: ROLES[t.Role__c] ?? t.Role__c,
            active: t.Active__c,
            qualifiedLead: Boolean(t.Qualified_As_Lead__c),
            email: t.Email__c,
            mobile: t.Mobile__c,
            preferredChannel: CHANNELS[t.Preferred_Channel__c] ?? t.Preferred_Channel__c ?? null
        })),
        usualBlocks: list('usualBlocks').map((b) => ({
            id: b.Id,
            teacherId: b.Teacher__c,
            kind: KINDS[b.Kind__c] ?? b.Kind__c,
            roomId: b.Room__c,
            weekday: weekdayNumber(b.Weekday__c),
            start: wallClock(b.Start_Time__c),
            end: wallClock(b.End_Time__c),
            effectiveFrom: b.Effective_From__c,
            effectiveUntil: b.Effective_Until__c
        })),
        // The reason travels only for the absences table; the rules never read it (D25).
        absences: list('absences').map((a) => ({
            id: a.Id,
            teacherId: a.Teacher__c,
            date: a.Date__c,
            start: wallClock(a.Start_Time__c),
            end: wallClock(a.End_Time__c),
            reason: a.Reason__c,
            // The request whose Accept recorded it, so a change to that request can update it (LEAVE-27).
            requestId: a.Request__c
        })),
        // DATA-31: a cover is for a room (roomId) or a special program (programId), never both.
        covers: list('covers').map((c) => ({
            id: c.Id,
            teacherId: c.Teacher__c,
            ...(c.Program__c ? { programId: c.Program__c } : {}),
            ...(c.Room__c || !c.Program__c ? { roomId: c.Room__c } : {}),
            date: c.Date__c,
            start: wallClock(c.Start_Time__c),
            end: wallClock(c.End_Time__c)
        })),
        // DATA-29: special programs (D106), set up once, and the days they are placed on (R27).
        programs: list('programs').map((p) => ({
            id: p.Id,
            name: p.Name,
            active: p.Active__c,
            roomId: p.Room__c ?? null,
            place: p.Place__c ?? '',
            start: wallClock(p.Start_Time__c),
            end: wallClock(p.End_Time__c),
            ageGroupId: p.Age_Group__c ?? null,
            childCount: p.Child_Count__c ?? null,
            staffNeeded: p.Staff_Needed__c ?? null
        })),
        programDays: list('programDays').map((d) => ({
            id: d.Id,
            programId: d.Program__c,
            date: d.Date__c,
            repeatUntil: d.Repeat_Until__c ?? null,
            skippedDates: datesOf(d.Skipped_Dates__c),
            start: wallClock(d.Start_Time__c),
            end: wallClock(d.End_Time__c)
        })),
        // Rooms the admin marked fine for a time (D92, R20): who marked it is Salesforce's own record of
        // who made it, by first name as Kvell names people elsewhere ("Marked fine by Dana").
        overrides: list('overrides').map((o) => ({
            id: o.Id,
            roomId: o.Room__c,
            date: o.Date__c,
            start: wallClock(o.Start_Time__c),
            end: wallClock(o.End_Time__c),
            note: o.Note__c ?? '',
            by: o.CreatedBy?.FirstName || o.CreatedBy?.Name || '',
            byId: o.CreatedById ?? null,
            at: o.CreatedDate ?? null
        })),
        // Time-off requests to process (D65). Their text, like an absence reason, is for the requests screen only.
        requests: list('requests').map((r) => ({
            id: r.Id,
            teacherId: r.Teacher__c,
            source: SOURCES[r.Source__c] ?? r.Source__c,
            kind: REQUEST_KINDS[r.Kind__c] ?? r.Kind__c,
            // DATA-28 (D99): the center's own reason, held in the Kind field (a text field labelled Reason) as
            // its name, exactly as it is; an old Sick, Vacation or Other comes as it was, for Time off to map.
            reason: r.Kind__c ?? null,
            status: STATUSES[r.Status__c] ?? r.Status__c,
            text: r.Text__c,
            from: r.From__c,
            startDate: r.Start_Date__c,
            endDate: r.End_Date__c,
            start: wallClock(r.Start_Time__c),
            end: wallClock(r.End_Time__c),
            // The admin has checked what was read from its message (D66).
            checked: r.Checked__c === true,
            // The earlier request this one changes, and whether the admin said it stands on its own (LEAVE-26, LEAVE-27).
            replacesId: r.Replaces__c,
            separate: r.Separate__c === true,
            // When it was added (a date and time), to say which came first.
            added: r.CreatedDate
        })),
        // Messages to teachers (R18): drafts, and those sent or failed lately. Their text never holds an absence reason (D25).
        messages: list('messages').map((m) => ({
            id: m.Id,
            teacherId: m.Teacher__c,
            date: m.Date__c,
            subject: m.Subject__c ?? '',
            body: m.Body__c ?? '',
            kvellText: m.Kvell_Text__c ?? '',
            before: m.Before__c ?? '',
            status: MESSAGE_STATUSES[m.Status__c] ?? m.Status__c,
            channel: CHANNELS[m.Channel__c] ?? m.Channel__c ?? null,
            kind: MESSAGE_KINDS[m.Kind__c] ?? m.Kind__c ?? 'new',
            edited: m.Edited__c === true,
            // Who saved their own text, so To send can name them when two admins work (MSG-31).
            editedBy: m.Edited_By__c,
            editedByName: m.Edited_By__r?.FirstName,
            changedSinceEdit: m.Changed_Since_Edit__c === true,
            sentAt: m.Sent_At__c ?? null,
            sentBy: m.Sent_By__r?.Name ?? null,
            result: m.Result__c ?? ''
        })),
        // The link records' own ids, so a change to a room's age groups or a special day's rooms can
        // add and remove exactly the links that changed.
        links: {
            roomAgeGroups: list('roomAgeGroups').map((l) => ({ id: l.Id, roomId: l.Room__c, ageGroupId: l.Age_Group__c })),
            specialDayRooms: list('specialDayRooms').map((l) => ({ id: l.Id, specialDayId: l.Special_Day__c, roomId: l.Room__c }))
        }
    };
}

function weekdayNumber(value) {
    return WEEKDAYS[value] ?? value;
}

/**
 * DATA-25: the days taken off a repeat, held in Salesforce as dates separated by commas
 * ("2026-12-18,2027-01-01"). An odd entry passes through, so it matches no date and changes nothing.
 */
function datesOf(value) {
    return typeof value === 'string' ? value.split(/[\s,;]+/).filter(Boolean) : [];
}

/**
 * A Salesforce Time as "HH:MM". It may arrive as "07:30:00.000Z" (no time zone is meant: a Time
 * field has none), "07:30:00", "07:30", or milliseconds after midnight. Blank stays null. A time
 * with seconds isn't trimmed to fit: it passes through so the rules refuse it (R11).
 */
export function wallClock(value) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value === 'number') {
        if (!Number.isInteger(value) || value < 0 || value % 60000) return value;
        const minutes = value / 60000;
        return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    }
    const match = /^(\d{2}):(\d{2})(?::00(?:\.0{1,3})?)?Z?$/.exec(value);
    return match ? `${match[1]}:${match[2]}` : value;
}

// ---------- back to Salesforce ----------

const API_NAMES = {
    center: 'Kvell_Center__c',
    ageGroup: 'Kvell_Age_Group__c',
    room: 'Kvell_Room__c',
    teacher: 'Kvell_Teacher__c',
    usualBlock: 'Kvell_Usual_Block__c',
    absence: 'Kvell_Absence__c',
    cover: 'Kvell_Cover__c',
    specialDay: 'Kvell_Special_Day__c',
    request: 'Kvell_Request__c',
    message: 'Kvell_Message__c',
    override: 'Kvell_Override__c',
    program: 'Kvell_Program__c',
    programDay: 'Kvell_Program_Day__c',
    roomAgeGroup: 'Kvell_Room_Age_Group__c',
    specialDayRoom: 'Kvell_Special_Day_Room__c'
};

const invert = (table) => Object.fromEntries(Object.entries(table).map(([k, v]) => [v, k]));
const WEEKDAY_NAMES = invert(WEEKDAYS);
const KIND_NAMES = invert(KINDS);
const ROLE_NAMES = invert(ROLES);
const SOURCE_NAMES = invert(SOURCES);
const REQUEST_KIND_NAMES = invert(REQUEST_KINDS);
const STATUS_NAMES = invert(STATUSES);
const CHANNEL_NAMES = invert(CHANNELS);
const MESSAGE_STATUS_NAMES = invert(MESSAGE_STATUSES);
const MESSAGE_KIND_NAMES = invert(MESSAGE_KINDS);
const channelName = (c) => CHANNEL_NAMES[c] ?? c;

/** "HH:MM" as a Salesforce Time value; blank clears it. */
function toTime(value) {
    return value ? `${value}:00.000Z` : null;
}

// Each kind: its fields, from the rules' names to Salesforce's, with how a value is written.
const FIELDS = {
    center: {
        name: ['Name'], openTime: ['Open_Time__c', toTime], closeTime: ['Close_Time__c', toTime],
        openWeekdays: ['Open_Weekdays__c', (days) => days.map((d) => WEEKDAY_NAMES[d] ?? d).join(';')],
        timeZone: ['Time_Zone__c'], words: ['Words__c', (w) => JSON.stringify(w)],
        absenceReasons: ['Absence_Reasons__c', (list) => list.join('\n')], leadRequired: null,
        channels: ['Channels__c', (list) => list.map(channelName).join(';')], defaultChannel: ['Default_Channel__c', channelName],
        kvellEmail: ['Kvell_Email__c', (v) => v || null]
    },
    ageGroup: { name: ['Name'], childrenPerTeacher: ['Children_Per_Teacher__c'], napChildrenPerTeacher: ['Nap_Children_Per_Teacher__c'] },
    room: {
        name: ['Name'], displayOrder: ['Display_Order__c'], active: ['Active__c'], childCount: ['Child_Count__c'],
        napStart: ['Nap_Start__c', toTime], napEnd: ['Nap_End__c', toTime],
        openTime: ['Open_Time__c', toTime], closeTime: ['Close_Time__c', toTime]
    },
    teacher: {
        name: ['Name'], role: ['Role__c', (r) => ROLE_NAMES[r] ?? r], active: ['Active__c'],
        qualifiedLead: ['Qualified_As_Lead__c'], email: ['Email__c'], mobile: ['Mobile__c'], preferredChannel: ['Preferred_Channel__c', channelName]
    },
    usualBlock: {
        teacherId: ['Teacher__c'], kind: ['Kind__c', (k) => KIND_NAMES[k] ?? k], roomId: ['Room__c'],
        weekday: ['Weekday__c', (d) => WEEKDAY_NAMES[d] ?? d], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime],
        effectiveFrom: ['Effective_From__c'], effectiveUntil: ['Effective_Until__c']
    },
    absence: {
        teacherId: ['Teacher__c'], date: ['Date__c'], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime], reason: ['Reason__c'],
        requestId: ['Request__c']
    },
    cover: { teacherId: ['Teacher__c'], roomId: ['Room__c'], programId: ['Program__c'], date: ['Date__c'], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime] },
    // DATA-30: a special program and the days it is placed on (D106).
    program: {
        name: ['Name'], active: ['Active__c'], roomId: ['Room__c', (v) => v || null], place: ['Place__c', (v) => v || null],
        start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime], ageGroupId: ['Age_Group__c', (v) => v || null],
        childCount: ['Child_Count__c'], staffNeeded: ['Staff_Needed__c']
    },
    programDay: {
        programId: ['Program__c'], date: ['Date__c'], repeatUntil: ['Repeat_Until__c'],
        skippedDates: ['Skipped_Dates__c', (list) => (list.length ? list.join(',') : null)], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime]
    },
    specialDay: {
        label: ['Name'], date: ['Date__c'], closed: ['Closed__c'], openTime: ['Open_Time__c', toTime], closeTime: ['Close_Time__c', toTime],
        repeatUntil: ['Repeat_Until__c'], skippedDates: ['Skipped_Dates__c', (list) => (list.length ? list.join(',') : null)]
    },
    request: {
        teacherId: ['Teacher__c'], source: ['Source__c', (s) => SOURCE_NAMES[s] ?? s], kind: ['Kind__c', (k) => REQUEST_KIND_NAMES[k] ?? k],
        reason: ['Kind__c'],
        status: ['Status__c', (s) => STATUS_NAMES[s] ?? s], text: ['Text__c'], from: ['From__c'],
        startDate: ['Start_Date__c'], endDate: ['End_Date__c'], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime],
        checked: ['Checked__c'], replacesId: ['Replaces__c'], separate: ['Separate__c']
    },
    // Who marked it fine and when are Salesforce's to record (CreatedBy, CreatedDate), never written here.
    override: { roomId: ['Room__c'], date: ['Date__c'], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime], note: ['Note__c'] },
    // Who sent it and when are Salesforce's to record (KvellController.sendMessages), never written here.
    message: {
        teacherId: ['Teacher__c'], date: ['Date__c'], subject: ['Subject__c'], body: ['Body__c'], kvellText: ['Kvell_Text__c'], before: ['Before__c'],
        status: ['Status__c', (s) => MESSAGE_STATUS_NAMES[s] ?? s], channel: ['Channel__c', channelName], kind: ['Kind__c', (k) => MESSAGE_KIND_NAMES[k] ?? k],
        edited: ['Edited__c'], editedBy: ['Edited_By__c'], changedSinceEdit: ['Changed_Since_Edit__c'], result: ['Result__c']
    },
    // A link's own record, for a center loaded whole (preview/asRecords.js); a change sets links through the door (toDoorSteps).
    roomAgeGroup: { roomId: ['Room__c'], ageGroupId: ['Age_Group__c'] },
    specialDayRoom: { specialDayId: ['Special_Day__c'], roomId: ['Room__c'] }
};

/**
 * A record in the rules' shape as Salesforce fields, for Kvell's door: { apiName, fields },
 * with Id in fields when it already exists. Only the keys present are written; null clears a field.
 * Links (a room's ageGroupIds, a special day's roomIds) aren't fields: the door sets them (toDoorSteps).
 */
export function toRecordFields(kind, record) {
    const map = FIELDS[kind];
    if (!map) throw new Error(`Not a kind Kvell saves: ${kind}`);
    const fields = record.id ? { Id: record.id } : {};
    for (const [key, value] of Object.entries(record)) {
        const target = map[key];
        if (!target || value === undefined) continue;
        const [name, write] = target;
        fields[name] = value === null || !write ? value : write(value);
    }
    return { apiName: API_NAMES[kind], fields };
}

/** The Salesforce object a kind is saved in. */
export function apiNameOf(kind) {
    return API_NAMES[kind];
}

// ---------- Kvell's one door for changes (HIST) ----------

const AREAS = {
    cover: 'Covers', absence: 'Absences', usualBlock: 'Schedules', room: 'Rooms', ageGroup: 'Rooms', dailyCount: 'Rooms',
    teacher: 'Teachers', center: 'Setup', specialDay: 'Setup', request: 'Requests', message: 'Messages', override: 'Rooms',
    program: 'Setup', programDay: 'Setup'
};
const HELD = {
    ageGroup: 'ageGroups', room: 'rooms', teacher: 'teachers', usualBlock: 'usualBlocks', absence: 'absences', cover: 'covers', request: 'requests',
    message: 'messages', dailyCount: 'dailyCounts', override: 'overrides', program: 'programs', programDay: 'programDays'
};
const LINK_KINDS = { room: ['ageGroupIds', 'roomAgeGroups'], specialDay: ['roomIds', 'specialDayRooms'] };

/** "2026-12-08" as " on Tuesday, December 8"; nothing for a missing date. */
function onDay(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
    return ` on ${new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`))}`;
}

/** ", 10:45 AM to 11:15 AM"; nothing without both times. */
function atTimes(start, end) {
    return typeof start === 'string' && typeof end === 'string' && start && end ? `, ${spoken(start, end)}` : '';
}

/** A change's records: one saveRecord or removeRecord each, flattened from saveRecords. */
function partsOf(change) {
    if (change?.type === 'saveRecords') return (change.changes ?? []).flatMap(partsOf);
    return change?.type === 'saveRecord' || change?.type === 'removeRecord' ? [change] : [];
}

const nameOf = (list, id) => (list ?? []).find((x) => x.id === id)?.name?.trim() || '(no name)';
/** Where a cover is: the place it staffs, its special program's name, else its room's (DATA-31, R29). */
const placeOf = (r, data) => placeName(data, coverPlaceId(r));

/** The record a part is about: what was sent over what is held, so a change names what it changes. */
function heldRecord(part, data) {
    const list = part.kind === 'specialDay' ? data?.center?.specialDays : data?.[HELD[part.kind]];
    const id = part.type === 'removeRecord' ? part.id : part.record?.id;
    const held = id ? (list ?? []).find((r) => r.id === id) : undefined;
    return { ...held, ...(part.type === 'saveRecord' ? part.record : {}) };
}

/**
 * HIST-3: what a record is called in a refusal, in the center's words, never with an absence
 * reason (D25): "Infants 3", "Avery Elmstead's cover in Infants 3".
 */
export function recordName(part, data) {
    const words = data?.words;
    const r = heldRecord(part, data);
    const teacher = nameOf(data?.teachers, r.teacherId);
    switch (part.kind) {
        case 'cover':
            return `${teacher}'s ${word('cover', words)} in ${placeOf(r, data)}`;
        case 'programDay':
            return `${nameOf(data?.programs, r.programId)}${onDay(r.date)}`;
        case 'absence':
            return `${teacher}'s ${word('absence', words)}`;
        case 'usualBlock':
            return `${teacher}'s ${word('usualSchedule', words)}`;
        case 'request':
            return `${teacher}'s ${word('request', words)}`;
        case 'message':
            return `the ${word('message', words)} to ${teacher}`;
        case 'specialDay':
            return r.label?.trim() || 'the special day';
        case 'override':
            return `the fine mark on ${nameOf(data?.rooms, r.roomId)}`;
        case 'center':
            return "the center's settings";
        default:
            return r.name?.trim() || `the ${word(part.kind, words)}`;
    }
}

/** One record changed, in plain words: "Added a cover, Avery Elmstead in Infants 3 on Tuesday, December 8, 10:45 AM to 11:15 AM". */
function partLabel(part, data) {
    const words = data?.words;
    const r = heldRecord(part, data);
    const verb = part.type === 'removeRecord' ? 'Removed' : part.record?.id ? 'Changed' : 'Added';
    const teacher = nameOf(data?.teachers, r.teacherId);
    switch (part.kind) {
        case 'cover':
            return `${verb} ${aWord('cover', words)}, ${teacher} in ${placeOf(r, data)}${onDay(r.date)}${atTimes(r.start, r.end)}`;
        case 'program':
            // HIST-15: "Added a special program, Saturday Family Gym".
            if (verb === 'Added') return `Added ${aWord('program', words)}, ${recordName(part, data)}`;
            // HIST-17: a change says it is to a special program, and making one inactive or active again says so.
            if (verb === 'Changed') {
                const held = data?.programs?.find((p) => p.id === part.record?.id);
                const active = part.record?.active;
                if (held && typeof active === 'boolean' && active !== (held.active !== false)) return `Made the ${word('program', words)} ${recordName(part, data)} ${active ? 'active again' : 'inactive'}`;
                return `Changed the ${word('program', words)} ${recordName(part, data)}`;
            }
            {
                // HIST-18: removing a special program removes its days with it, and says so.
                const placed = (data?.programDays ?? []).some((d) => d.programId === part.id);
                return `Removed the ${word('program', words)} ${recordName(part, data)}${placed ? ' and every day it was placed on' : ''}`;
            }
        case 'programDay': {
            // HIST-15: "Placed Saturday Family Gym on Saturday, December 12"; a day taken off a repeat is that day removed (as DATA-27).
            const program = nameOf(data?.programs, r.programId);
            const was = data?.programDays?.find((d) => d.id === part.record?.id)?.skippedDates ?? [];
            const taken = verb === 'Changed' ? (part.record?.skippedDates ?? []).filter((d) => !was.includes(d)) : [];
            if (taken.length === 1) return `Took ${program} off${onDay(taken[0])} only`;
            if (verb === 'Added') return `Placed ${program}${onDay(r.date)}${r.repeatUntil ? `, every week until${onDay(r.repeatUntil).replace(/^ on/, '')}` : ''}`;
            return verb === 'Removed' ? `Took ${program} off${onDay(r.date)}` : `Changed ${program}${onDay(r.date)}`;
        }
        case 'absence':
            return `${verb === 'Added' ? 'Recorded' : verb} ${aWord('absence', words)}, ${teacher}${onDay(r.date)}${atTimes(r.start, r.end)}`;
        case 'usualBlock':
            return `Changed ${teacher}'s ${word('usualSchedule', words)}`;
        case 'specialDay': {
            // DATA-27: a day taken off a repeat is said as that day removed, the rest staying.
            const was = data?.center?.specialDays?.find((d) => d.id === part.record?.id)?.skippedDates ?? [];
            const taken = verb === 'Changed' ? (part.record?.skippedDates ?? []).filter((d) => !was.includes(d)) : [];
            if (taken.length === 1) return `Removed ${recordName(part, data)}${onDay(taken[0])} only`;
            return verb === 'Changed' ? `Changed ${recordName(part, data)}${onDay(r.date)}` : `${verb} a special day, ${recordName(part, data)}${onDay(r.date)}`;
        }
        case 'center':
            return "Changed the center's settings";
        case 'override': {
            // ACT-60, ACT-61: "Marked Infants 3 fine on Tuesday, December 8, 9:00 AM to 10:15 AM: fewer children".
            const room = nameOf(data?.rooms, r.roomId);
            if (verb === 'Added') return `Marked ${room} fine${onDay(r.date)}${atTimes(r.start, r.end)}: fewer children`;
            return `${verb} the fine mark on ${room}${onDay(r.date)}${atTimes(r.start, r.end)}`;
        }
        case 'request':
            if (verb === 'Added') return `Added ${aWord('request', words)} from ${teacher}`;
            return `${r.status === 'setAside' ? 'Set aside' : 'Changed'} ${teacher}'s ${word('request', words)}`;
        case 'message':
            if (verb === 'Added') return `Drafted ${aWord('message', words)} to ${teacher}${onDay(r.date)}`;
            return `${r.status === 'discarded' ? "Didn't send" : 'Changed'} the ${word('message', words)} to ${teacher}${onDay(r.date)}`;
        default:
            return verb === 'Added' ? `Added ${aWord(part.kind, words)}, ${recordName(part, data)}` : `${verb} ${recordName(part, data)}`;
    }
}

/**
 * HIST-6: a change from a screen as the history and Undo name it, in the center's words (D48),
 * never with an absence reason (D25): { label, area, action }. An Accept names its request.
 */
export function describeChange(change, data) {
    const words = data?.words;
    if (change?.type === 'addCover') {
        const c = change.cover;
        return { label: `Added ${aWord('cover', words)}, ${nameOf(data?.teachers, c.teacherId)} in ${placeOf(c, data)}${onDay(c.date)}${atTimes(c.start, c.end)}`, area: 'Covers', action: 'Added' };
    }
    if (change?.type === 'sendMessages') {
        const n = change.ids?.length ?? 0;
        return { label: `Sent ${n} ${n === 1 ? word('message', words) : word('messages', words)}`, area: 'Messages', action: 'Sent' };
    }
    const parts = partsOf(change);
    if (!parts.length) return { label: 'A change', area: 'Setup', action: 'Changed' };
    const action = parts.every((p) => p.type === 'saveRecord' && !p.record?.id && p.kind !== 'center') ? 'Added' : parts.every((p) => p.type === 'removeRecord') ? 'Removed' : 'Changed';
    const accepted = parts.find((p) => p.kind === 'request' && p.type === 'saveRecord' && p.record?.status === 'accepted');
    if (accepted) {
        const n = parts.filter((p) => p.kind === 'absence' && p.type === 'saveRecord' && !p.record?.id).length;
        const recorded = n ? `, ${n} ${n === 1 ? word('absence', words) : plural('absence', words)} recorded` : '';
        return { label: `Accepted ${nameOf(data?.teachers, heldRecord(accepted, data).teacherId)}'s ${word('request', words)}${recorded}`, area: 'Requests', action: 'Changed' };
    }
    const area = AREAS[parts[0].kind] ?? 'Setup';
    if (parts.every((p) => p.kind === 'usualBlock')) {
        // A block not held (outside the dates loaded) names nobody; the others say whose schedule it is.
        const known = parts.map((p) => heldRecord(p, data).teacherId).filter(Boolean);
        const teachers = [...new Set(known.map((id) => nameOf(data?.teachers, id)))];
        if (!teachers.length) teachers.push(nameOf(data?.teachers, null));
        // A block dragged or moved by Move… or Copy… (TEACH-40, TEACH-43) says so: "Moved a block in Ana Example's usual schedule".
        if (change.how === 'move' || change.how === 'copy') {
            const copied = change.how === 'copy';
            return { label: `${copied ? 'Copied' : 'Moved'} a block in ${teachers.join(' and ')}'s ${word('usualSchedule', words)}`, area, action: copied ? 'Added' : 'Changed' };
        }
        return { label: `Changed ${teachers.join(' and ')}'s ${word('usualSchedule', words)}`, area, action: 'Changed' };
    }
    const first = partLabel(parts[0], data);
    return { label: parts.length > 1 ? `${first}, and ${parts.length - 1} more` : first, area, action };
}

/**
 * HIST-1: a change from a screen as steps for Kvell's door (KvellController.applyChange): a cover;
 * a record made (with a ref that later steps name as "@ref"), changed or removed, each with the
 * name a refusal uses; and a room's age groups or a special day's rooms as the links wanted, which
 * the door works out from what Salesforce holds (DATA-6). Fields are Salesforce's (toRecordFields).
 */
export function toDoorSteps(change, data) {
    if (change?.type === 'addCover') {
        const { teacherId, roomId, programId, date, start, end } = change.cover;
        // ACT-67: a cover for a special program names it instead of a room.
        if (programId) return [{ op: 'cover', ref: 'cover', teacherId, programId, date, start, end }];
        return [{ op: 'cover', ref: 'cover', teacherId, roomId, date, start, end }];
    }
    const steps = [];
    partsOf(change).forEach((part, i) => {
        const name = recordName(part, data);
        if (part.type === 'removeRecord') {
            steps.push({ op: 'delete', o: apiNameOf(part.kind), id: part.id, name });
            return;
        }
        const [linkKey, linkKind] = LINK_KINDS[part.kind] ?? [];
        const { [linkKey]: wanted, ...rest } = part.record ?? {};
        const { apiName, fields } = toRecordFields(part.kind, rest);
        const { Id: id, ...values } = fields;
        const ref = `r${i}`;
        steps.push(id ? { op: 'update', o: apiName, id, fields: values, name } : { op: 'create', o: apiName, ref, fields: values, name });
        if (linkKind && Array.isArray(wanted)) steps.push({ op: 'links', kind: linkKind, parent: id ?? `@${ref}`, wanted, name });
    });
    return steps;
}

const BACK = { Kvell_Cover__c: ['cover', 'covers'], Kvell_Usual_Block__c: ['usualBlock', 'usualBlocks'], Kvell_Absence__c: ['absence', 'absences'] };

/**
 * HIST-9: what an undo did (the door's `touched`: [{ o, id, op, after }]) as a change in the
 * screens' shape, so the teachers it moves get their messages drafted as for any change (R15,
 * MSG-7). A special day is given whole from the records held after the reload.
 */
export function undoneAsChange(touched, after) {
    const changes = [];
    for (const t of touched ?? []) {
        if (t.o === 'Kvell_Special_Day__c') {
            const day = (after?.center?.specialDays ?? []).find((d) => d.id === t.id);
            changes.push(t.op === 'delete' ? { type: 'removeRecord', kind: 'specialDay', id: t.id } : { type: 'saveRecord', kind: 'specialDay', record: day ?? { id: t.id } });
            continue;
        }
        const back = BACK[t.o];
        if (!back) continue;
        if (t.op === 'delete') changes.push({ type: 'removeRecord', kind: back[0], id: t.id });
        else changes.push({ type: 'saveRecord', kind: back[0], record: toCenterData({ [back[1]]: [{ Id: t.id, ...t.after }] })[back[1]][0] });
    }
    return { type: 'saveRecords', changes };
}

const NOTICE_NOUNS = { Covers: 'cover', Absences: 'absence', Schedules: 'usualSchedule', Rooms: 'room', Teachers: 'teacher', Requests: 'request', Messages: 'message' };
const NOTICE_VERBS = { Added: 'added', Changed: 'changed', Removed: 'removed', Sent: 'sent', Undone: 'undone' };

/**
 * HIST-11: what is said when changes made elsewhere arrive: "Jordan's changes are in: 2 covers
 * added." `entries` are history entries (newest first); `me` is the signed-in admin, whose changes
 * from another window are said as theirs.
 */
export function noticeOf(entries, me, words) {
    const byWho = new Map();
    for (const e of [...(entries ?? [])].reverse()) {
        const who = e.byId === me ? 'Your changes from another window' : `${e.by || 'Someone'}'s changes`;
        const counts = byWho.get(who) ?? new Map();
        byWho.set(who, counts);
        const key = `${e.area}|${e.action}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...byWho].map(([who, counts]) => {
        const said = [...counts].map(([key, n]) => {
            const [area, action] = key.split('|');
            const noun = NOTICE_NOUNS[area];
            const changes = n === 1 ? 'change' : 'changes';
            if (!noun) return area === 'Setup' ? `${n} ${changes} to setup` : `${n} other ${changes}`;
            const verb = area === 'Absences' && action === 'Added' ? 'recorded' : NOTICE_VERBS[action] ?? 'changed';
            return `${n} ${n === 1 ? word(noun, words) : plural(noun, words)} ${verb}`;
        });
        return `${who} are in: ${said.join(', ')}.`;
    }).join(' ');
}

/** The center's plural: its own word when it has one ("classrooms"), otherwise the word with an s. */
function plural(noun, words) {
    const key = `${noun}s`;
    return words?.[key] || ['rooms', 'teachers', 'requests', 'messages'].includes(key) ? word(key, words) : `${word(noun, words)}s`;
}
