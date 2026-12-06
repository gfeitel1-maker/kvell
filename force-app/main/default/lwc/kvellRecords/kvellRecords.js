import { parseWords } from 'c/kvellWords';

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
const ROLES = { Lead: 'lead', Assistant: 'assistant', Float: 'float' };
const SOURCES = { Email: 'email', Paste: 'paste', Upload: 'upload', Form: 'form' };
const REQUEST_KINDS = { Sick: 'sick', Vacation: 'vacation', Other: 'other' };
const STATUSES = { New: 'new', Accepted: 'accepted', 'Set aside': 'setAside', Replaced: 'replaced' };
// Messages to teachers (R18, R19): the channel picklists' values, and a message's status and kind.
const CHANNELS = { 'Salesforce Email': 'email', Copy: 'copy', Outlook: 'outlook', Vonage: 'vonage', Teams: 'teams' };
const MESSAGE_STATUSES = { Draft: 'draft', Sent: 'sent', Failed: 'failed', Discarded: 'discarded' };
const MESSAGE_KINDS = { New: 'new', Update: 'update' };

/**
 * raw: the record lists as the Apex loader returns them:
 * { centers, ageGroups, rooms, roomAgeGroups, dailyCounts, teachers, usualBlocks, absences, covers,
 *   specialDays, specialDayRooms }. Any list may be missing.
 * Returns { center, ageGroups, rooms, dailyCounts, teachers, usualBlocks, absences, covers, words }.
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
            specialDays: list('specialDays').map((d) => ({
                id: d.Id,
                date: d.Date__c,
                label: d.Name,
                closed: Boolean(d.Closed__c),
                openTime: wallClock(d.Open_Time__c),
                closeTime: wallClock(d.Close_Time__c),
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
            ageGroupIds: linked(list('roomAgeGroups'), 'Room__c', 'Age_Group__c', r.Id)
        })),
        dailyCounts: list('dailyCounts').map((c) => ({ id: c.Id, roomId: c.Room__c, date: c.Date__c, count: c.Count__c, source: c.Source__c })),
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
        covers: list('covers').map((c) => ({
            id: c.Id,
            teacherId: c.Teacher__c,
            roomId: c.Room__c,
            date: c.Date__c,
            start: wallClock(c.Start_Time__c),
            end: wallClock(c.End_Time__c)
        })),
        // Time-off requests to process (D65). Their text, like an absence reason, is for the requests screen only.
        requests: list('requests').map((r) => ({
            id: r.Id,
            teacherId: r.Teacher__c,
            source: SOURCES[r.Source__c] ?? r.Source__c,
            kind: REQUEST_KINDS[r.Kind__c] ?? r.Kind__c,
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
        channels: ['Channels__c', (list) => list.map(channelName).join(';')], defaultChannel: ['Default_Channel__c', channelName]
    },
    ageGroup: { name: ['Name'], childrenPerTeacher: ['Children_Per_Teacher__c'], napChildrenPerTeacher: ['Nap_Children_Per_Teacher__c'] },
    room: {
        name: ['Name'], displayOrder: ['Display_Order__c'], active: ['Active__c'], childCount: ['Child_Count__c'],
        napStart: ['Nap_Start__c', toTime], napEnd: ['Nap_End__c', toTime]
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
    cover: { teacherId: ['Teacher__c'], roomId: ['Room__c'], date: ['Date__c'], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime] },
    specialDay: {
        label: ['Name'], date: ['Date__c'], closed: ['Closed__c'], openTime: ['Open_Time__c', toTime], closeTime: ['Close_Time__c', toTime]
    },
    request: {
        teacherId: ['Teacher__c'], source: ['Source__c', (s) => SOURCE_NAMES[s] ?? s], kind: ['Kind__c', (k) => REQUEST_KIND_NAMES[k] ?? k],
        status: ['Status__c', (s) => STATUS_NAMES[s] ?? s], text: ['Text__c'], from: ['From__c'],
        startDate: ['Start_Date__c'], endDate: ['End_Date__c'], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime],
        checked: ['Checked__c'], replacesId: ['Replaces__c'], separate: ['Separate__c']
    },
    // Who sent it and when are Salesforce's to record (KvellController.sendMessages), never written here.
    message: {
        teacherId: ['Teacher__c'], date: ['Date__c'], subject: ['Subject__c'], body: ['Body__c'], kvellText: ['Kvell_Text__c'], before: ['Before__c'],
        status: ['Status__c', (s) => MESSAGE_STATUS_NAMES[s] ?? s], channel: ['Channel__c', channelName], kind: ['Kind__c', (k) => MESSAGE_KIND_NAMES[k] ?? k],
        edited: ['Edited__c'], changedSinceEdit: ['Changed_Since_Edit__c'], result: ['Result__c']
    }
};

/**
 * A record in the rules' shape as Salesforce fields, for the record service: { apiName, fields },
 * with Id in fields when it already exists. Only the keys present are written; null clears a field.
 * Links (a room's ageGroupIds, a special day's roomIds) aren't fields: see linkChanges.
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

/**
 * What to add and remove so a room's age groups (or a special day's rooms) become `wanted`:
 * { add: [{ apiName, fields }], remove: [link ids] }. `links` is data.links, read fresh. A link held
 * twice (a link made before keys, DATA-8) is removed down to one, so copies never build up.
 * Each new link carries its key, "<parentId>:<childId>", which Salesforce holds unique (DATA-8).
 */
export function linkChanges(kind, parentId, wanted, links) {
    const [list, parentKey, childKey, apiName, parentField, childField] =
        kind === 'roomAgeGroups'
            ? [links?.roomAgeGroups ?? [], 'roomId', 'ageGroupId', API_NAMES.roomAgeGroup, 'Room__c', 'Age_Group__c']
            : [links?.specialDayRooms ?? [], 'specialDayId', 'roomId', API_NAMES.specialDayRoom, 'Special_Day__c', 'Room__c'];
    const current = list.filter((l) => l[parentKey] === parentId);
    const want = new Set(wanted);
    return {
        add: [...want].filter((id) => !current.some((l) => l[childKey] === id)).map((id) => ({ apiName, fields: { [parentField]: parentId, [childField]: id, Unique_Key__c: `${parentId}:${id}` } })),
        remove: current.filter((l, i) => !want.has(l[childKey]) || current.findIndex((k) => k[childKey] === l[childKey]) < i).map((l) => l.id)
    };
}

/** The Salesforce object a kind is saved in. */
export function apiNameOf(kind) {
    return API_NAMES[kind];
}
