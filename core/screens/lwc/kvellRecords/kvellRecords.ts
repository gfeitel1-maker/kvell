import { parseWords, wordsFor } from 'c/kvellWords';
import { sheetOf } from 'c/kvellKinds';
import { splitDates } from 'c/kvellDateTime';
import { partsOf, recordName, rowWords } from 'c/kvellChangeWords';
import type { Records, Id, CenterData, WeekMark, PayPeriod, NeedLine } from 'kvell/types';
import type { Change, Fields } from 'c/kvellChangeWords';

/** any: a record as the Apex loader or the door sends it, any of Kvell's objects; read field by field, and an odd value passes through as it came (see below), never checked here. */
export type SalesforceRecord = any;
/** the record lists by name any: each writer below takes its own field's value as the screens hold it (a list, a time, a word). */
export type SalesforceLists = Record<string, SalesforceRecord[] | undefined>;
/** a field's Salesforce name, and how a value is written; null: never written */
export type FieldMap = [string] | [string, (value: any) => unknown] | null;
/** a record an undo changed */
export type Touched = { o: string, id: Id, op: string, after?: Record<string, unknown> };

/**
 * Salesforce records to the center data the coverage rules take (docs/data.md, "Rules input").
 * The one place that knows Kvell's object and field names, picklist values and how Salesforce
 * sends times. Plain TypeScript with no Apex import, so it's tested without an org; the Apex
 * loader only queries.
 *
 * Nothing is dropped or fixed here: an odd value passes through as it came, so the rules show it
 * as a problem (a weekday that isn't a day, a time with seconds, two records with one id).
 */

/**
 * A table's own entry for `key`: a value Kvell doesn't know, whatever its name (`constructor`,
 * `toString`), finds nothing, never something every object has (DATA-2, follow-up 42).
 */
function own<T>(table: Readonly<Record<string, T>>, key: string | number): T | undefined {
    return Object.hasOwn(table, key) ? table[key] : undefined;
}

const WEEKDAYS: Record<string, number> = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6, Sunday: 7 };
const KINDS: Record<string, string> = { Room: 'room', Break: 'break', Planning: 'planning', 'On Shift': 'onShift', Available: 'available' };
// R43, R46 (D203): what a day change changes: a break, a planning time, or the teacher's hours for the day.
const DAY_KINDS: Record<string, string> = { Break: 'break', Planning: 'planning', Hours: 'hours' };
// R36 (D154, D163): how a usual block repeats. A block saved before D163 to repeat every 2, 3 or 4 weeks
// is read as it was ('every2' to 'every4'), so the rules show it for the admin to change, never as every week.
const REPEATS: Record<string, string> = { 'Every Week': 'weekly', 'On Chosen Dates': 'dates' };
const RETIRED_REPEATS: Record<string, string> = { 'Every 2 Weeks': 'every2', 'Every 3 Weeks': 'every3', 'Every 4 Weeks': 'every4' };
// D163: admin is a fifth role, beside lead, assistant, float and substitute.
const ROLES: Record<string, string> = { Lead: 'lead', Assistant: 'assistant', Float: 'float', Substitute: 'substitute', Admin: 'admin' };
const SOURCES: Record<string, string> = { Email: 'email', Paste: 'paste', Upload: 'upload', Form: 'form', 'Teacher email': 'teacherEmail' };
// A request's old kinds, from before it held one of the center's own reasons (D99). `kind` still reads
// them for the screens not moved to `reason` yet; `reason` is the field as it is (DATA-28).
const REQUEST_KINDS: Record<string, string> = { Sick: 'sick', Vacation: 'vacation', Other: 'other' };
const STATUSES: Record<string, string> = { New: 'new', Accepted: 'accepted', 'Set aside': 'setAside', Replaced: 'replaced', 'Not approved': 'notApproved' };
// Messages to teachers (R18, R19): the channel picklists' values, and a message's status and kind.
const CHANNELS: Record<string, string> = { 'Salesforce Email': 'email', Copy: 'copy', Outlook: 'outlook', Vonage: 'vonage', Teams: 'teams' };
const channelKey: (c: string) => string = (c) => own(CHANNELS, c) ?? c;
/** D199, SETUP-500: a center's pay period, by its picklist value. */
const PAY_PERIODS = { Weekly: 'weekly', 'Every two weeks': 'twoWeeks', 'Twice a month': 'twiceMonthly', Monthly: 'monthly' };
const MESSAGE_STATUSES: Record<string, string> = { Draft: 'draft', Sent: 'sent', Failed: 'failed', Discarded: 'discarded' };
const MESSAGE_KINDS: Record<string, string> = { New: 'new', Update: 'update', Written: 'written', Room: 'room', 'Time off': 'timeOff' };
// D116: the center's wording for each kind of Kvell's drafts, and its own ready-made messages (MSG-44, MSG-46).
const TEMPLATE_KINDS: Record<string, string> = { Change: 'change', Update: 'update', Back: 'back', Room: 'room', Own: 'own', Approved: 'approved', 'Not approved': 'notApproved' };

/**
 * raw: the record lists as the Apex loader returns them:
 * { centers, ageGroups, rooms, roomAgeGroups, teachers, usualBlocks, absences, covers,
 *   specialDays, specialDayRooms, overrides, dayChanges, programs, programDays, messageTemplates, calendarEvents }. Any list may be missing.
 * Returns { center, ageGroups, rooms, teachers, usualBlocks, absences, covers, dayChanges, overrides, programs,
 * programDays, messageTemplates, calendarEvents, words, ownWords }.
 * Daily child counts are never read (R26, D92): Salesforce keeps any there are, unused (DATA-26).
 * The records are one location's (DATA-39), so there is at most one center record.
 * @returns what it gives, field for field: more than Records says, as an odd value stored by
 *   hand passes through as it came (a time as "HH:MM", null or that value, TimeRead)
 */
export function toCenterData(raw: SalesforceLists = {}): CenterData {
    const list: (key: string) => SalesforceRecord[] = (key) => raw[key] ?? [];
    const center = list('centers')[0] ?? {};
    const ownWords = parseWords(center.Words__c);
    const linked: (links: SalesforceRecord[], parentField: string, childField: string, parentId: Id) => Id[] = (links, parentField, childField, parentId) =>
        links.filter((l) => l[parentField] === parentId).map((l) => l[childField]);
    return {
        center: {
            id: center.Id,
            name: center.Name,
            // KIND-8: its department sheet, only when it names one (none: the first).
            ...(center.Sheet__c ? { sheet: center.Sheet__c } : {}),
            absenceReasons: (center.Absence_Reasons__c ?? '').split('\n').map((r: string) => r.trim()).filter(Boolean),
            openTime: wallClock(center.Open_Time__c),
            closeTime: wallClock(center.Close_Time__c),
            openWeekdays: center.Open_Weekdays__c ? center.Open_Weekdays__c.split(';').map(weekdayNumber) : undefined,
            timeZone: center.Time_Zone__c,
            // How the center sends messages to teachers (D29, R19), and the one used when a teacher's own isn't set up.
            channels: center.Channels__c ? center.Channels__c.split(';').map(channelKey) : [],
            defaultChannel: channelKey(center.Default_Channel__c) ?? null,
            // Kvell's own email address, typed in Setup, so Time off can show where to forward (ACCESS-36, LEAVE-61).
            kvellEmail: center.Kvell_Email__c,
            // The first setup's items marked done, all four once setting up is finished (SETUP-181).
            // Kvell drafts no message about a change when ticked (D185, MSG-61); off unless ticked.
            draftsOff: Boolean(center.Drafts_Off__c),
            // D198, MSG-500: a cover also drafts a message to the room's other teachers that day; off unless ticked.
            tellRoom: Boolean(center.Tell_Room__c),
            // D199, SETUP-500: hours for payroll on Time off (off unless ticked), its pay period (weekly when
            // blank) and the first day of one, and whether breaks are added to the worked totals.
            payrollHours: Boolean(center.Hours_For_Payroll__c),
            payPeriod: (own(PAY_PERIODS, center.Pay_Period__c) ?? 'weekly') as PayPeriod,
            payPeriodFrom: center.Pay_Period_From__c ?? null,
            breaksInTotals: Boolean(center.Breaks_In_Totals__c),
            // DATA-63 (D235, D280): the center's last ID number, kept by the door apart from the locations, read for a Kvell file only (readPart 'idLast'); none until Kvell makes one.
            lastIdNumber: (raw['idLast'] as unknown as { Last__c?: number }[] | undefined)?.[0]?.Last__c ?? null,
            // R45, DATA-50 (D197): how many weeks the usual schedules repeat over (1, every week, when blank),
            // and the weeks numbered on the calendar.
            cycleWeeks: center.Cycle_Weeks__c ?? 1,
            // R47: the hours' notice time off needs (blank: none), the form's words after a refusal, and whether Time off notes a room's other teacher out.
            noticeHours: center.Notice_Needed__c ?? null,
            formWords: center.Form_Words__c ?? null,
            noteRoomOut: center.Note_Room_Out__c === true,
            centerContact: center.Center_Contact__c ?? null,
            tellTeacher: center.Tell_Teacher__c === true,
            teachersEmail: center.Teachers_Email__c === true,
            formOff: center.Form_Off__c === true,
            weekMarks: weekMarksOf(center.Week_Marks__c),
            setupDone: (center.Setup_Done__c ?? '').split(';').map((k: string) => k.trim()).filter(Boolean),
            specialDays: list('specialDays').map((d) => ({
                id: d.Id,
                date: d.Date__c,
                label: d.Name,
                closed: Boolean(d.Closed__c),
                // R47: no new time off is taken for it.
                noNewTimeOff: d.No_New_Time_Off__c === true,
                openTime: wallClock(d.Open_Time__c),
                closeTime: wallClock(d.Close_Time__c),
                // R23, DATA-25: it repeats every week on its weekday until this date, except the days taken off it.
                repeatUntil: d.Repeat_Until__c ?? null,
                skippedDates: datesOf(d.Skipped_Dates__c),
                // SETUP-150 (D158): the school-calendar event it came from; null for a day added by hand.
                fromCalendar: d.From_Calendar__c ?? null,
                roomIds: linked(list('specialDayRooms'), 'Special_Day__c', 'Room__c', d.Id)
            }))
        },
        // KIND-3, KIND-4: the words to show, worked out once here, and what the center typed, the only ones ever saved.
        words: wordsFor(ownWords, sheetOf({ sheet: center.Sheet__c })),
        ownWords,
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
            ageGroupIds: linked(list('roomAgeGroups'), 'Room__c', 'Age_Group__c', r.Id),
            // R64, DATA-83: its need lines, only when it has some.
            ...needsOf(r.Needs__c)
        })),
        teachers: list('teachers').map((t) => ({
            id: t.Id,
            name: t.Name,
            role: own(ROLES, t.Role__c) ?? t.Role__c,
            active: t.Active__c,
            // R5, DATA-68: the first day they count as active, only when they have one (none: always).
            ...(t.First_Day__c ? { firstDay: t.First_Day__c } : {}),
            // R5, DATA-44 (D153): the first day they count as inactive, for one not returning at a new school year.
            inactiveFrom: t.Inactive_From__c ?? null,
            qualifiedLead: Boolean(t.Qualified_As_Lead__c),
            email: t.Email__c,
            mobile: t.Mobile__c,
            // D235, D280: the teacher's ID number (the field keeps D230's name).
            employeeNumber: t.Employee_Number__c,
            preferredChannel: channelKey(t.Preferred_Channel__c) ?? null,
            // DATA-67: their details were erased (they are "Former teacher", with no details).
            erased: Boolean(t.Erased__c)
        })),
        usualBlocks: list('usualBlocks').map((b) => ({
            id: b.Id,
            teacherId: b.Teacher__c,
            kind: own(KINDS, b.Kind__c) ?? b.Kind__c,
            roomId: b.Room__c,
            weekday: weekdayNumber(b.Weekday__c),
            start: wallClock(b.Start_Time__c),
            end: wallClock(b.End_Time__c),
            effectiveFrom: b.Effective_From__c,
            effectiveUntil: b.Effective_Until__c,
            // R36, DATA-42 (D154, D163): how it repeats (blank is every week) and the chosen dates.
            repeats: own(REPEATS, b.Repeats__c) ?? own(RETIRED_REPEATS, b.Repeats__c) ?? b.Repeats__c ?? 'weekly',
            dates: datesOf(b.Dates__c),
            // R45, DATA-50: the weeks of the cycle it is in; none is every week.
            weeks: weeksOf(b.Weeks__c)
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
            end: wallClock(c.End_Time__c),
            // R38, DATA-45 (D163): the absent teacher this cover puts its teacher in the place of, for the whole day.
            ...(c.Stands_In_For__c ? { standsInFor: c.Stands_In_For__c } : {})
        })),
        // DATA-49 (D195, R44): one person in a meeting, one record a person, a meeting's people sharing its key;
        // it repeats as a usual block does: every week on its weekday (in certain weeks of the cycle, R45), or on chosen dates.
        meetings: list('meetings').map((m) => ({
            id: m.Id,
            teacherId: m.Teacher__c,
            name: m.Label__c,
            key: m.Meeting_Key__c,
            weekday: weekdayNumber(m.Weekday__c),
            start: wallClock(m.Start_Time__c),
            end: wallClock(m.End_Time__c),
            effectiveFrom: m.Effective_From__c,
            effectiveUntil: m.Effective_Until__c,
            repeats: own(REPEATS, m.Repeats__c) ?? m.Repeats__c ?? 'weekly',
            dates: datesOf(m.Dates__c),
            weeks: weeksOf(m.Weeks__c)
        })),
        // DATA-48 (D195, R43): a teacher's break or planning time changed for one date only: the usual one at
        // its usual times moved, its length changed or skipped (no times), or one added for the day (no usual times).
        dayChanges: list('dayChanges').map((d) => ({
            id: d.Id,
            teacherId: d.Teacher__c,
            date: d.Date__c,
            kind: own(DAY_KINDS, d.Kind__c) ?? d.Kind__c,
            // R46 (D203): the key one shift switch's people share; none for a break or planning change.
            switchKey: d.Switch_Key__c ?? null,
            usualStart: wallClock(d.Usual_Start_Time__c),
            usualEnd: wallClock(d.Usual_End_Time__c),
            start: wallClock(d.Start_Time__c),
            end: wallClock(d.End_Time__c)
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
            source: own(SOURCES, r.Source__c) ?? r.Source__c,
            kind: own(REQUEST_KINDS, r.Kind__c) ?? r.Kind__c,
            // DATA-28 (D99): the center's own reason, held in the Kind field (a text field labelled Reason) as
            // its name, exactly as it is; an old Sick, Vacation or Other comes as it was, for Time off to map.
            reason: r.Kind__c ?? null,
            status: own(STATUSES, r.Status__c) ?? r.Status__c,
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
            // MSG-49: a message the admin wrote may be about no day.
            date: m.Date__c ?? null,
            subject: m.Subject__c ?? '',
            body: m.Body__c ?? '',
            kvellText: m.Kvell_Text__c ?? '',
            before: m.Before__c ?? '',
            status: own(MESSAGE_STATUSES, m.Status__c) ?? m.Status__c,
            channel: channelKey(m.Channel__c) ?? null,
            kind: own(MESSAGE_KINDS, m.Kind__c) ?? m.Kind__c ?? 'new',
            edited: m.Edited__c === true,
            // Who saved their own text, so To send can name them when two admins work (MSG-31).
            editedBy: m.Edited_By__c,
            editedByName: m.Edited_By__r?.FirstName,
            changedSinceEdit: m.Changed_Since_Edit__c === true,
            sentAt: m.Sent_At__c ?? null,
            sentBy: m.Sent_By__r?.Name ?? null,
            result: m.Result__c ?? ''
        })),
        // D116, DATA-38: the center's wording for Kvell's drafts (one per kind) and its ready-made messages, with
        // their fill-in fields in braces; a ready-made message's own fields come one per line.
        messageTemplates: list('messageTemplates').map((t) => ({
            id: t.Id,
            name: t.Name ?? '',
            kind: own(TEMPLATE_KINDS, t.Kind__c) ?? t.Kind__c,
            subject: t.Subject__c ?? '',
            body: t.Body__c ?? '',
            fields: (t.Fields__c ?? '').split('\n').map((f: string) => f.trim()).filter(Boolean)
        })),
        // SETUP-155 (D158): the events of the school's calendar a file added days for, one per event per school
        // year, so the next version of the file shows days removed here by hand. Never shown; not read by the rules.
        calendarEvents: list('calendarEvents').map((e) => ({
            id: e.Id,
            name: e.Name ?? '',
            key: e.Event_Key__c ?? '',
            first: e.First_Day__c ?? null,
            last: e.Last_Day__c ?? null,
            eventPrint: e.Event_Print__c ?? '',
            datesPrint: e.Dates_Print__c ?? ''
        })),
        // The link records' own ids, so a change to a room's age groups or a special day's rooms can
        // add and remove exactly the links that changed.
        links: {
            roomAgeGroups: list('roomAgeGroups').map((l) => ({ id: l.Id, roomId: l.Room__c, ageGroupId: l.Age_Group__c })),
            specialDayRooms: list('specialDayRooms').map((l) => ({ id: l.Id, specialDayId: l.Special_Day__c, roomId: l.Room__c }))
        }
    };
}

function weekdayNumber(value: string): number | string {
    return own(WEEKDAYS, value) ?? value;
}

/**
 * DATA-25, DATA-42: dates held in Salesforce as one text ("2026-12-18,2027-01-01"), split as every part
 * splits them (splitDates: commas, semicolons, spaces or line breaks). An odd entry passes through: a
 * day taken off a repeat then matches no date; a chosen date makes its block flagged, never applying.
 */
function datesOf(value: unknown): string[] {
    // Split from one text, so each entry is text.
    return typeof value === 'string' ? (splitDates(value) as string[]) : [];
}

/**
 * R45, DATA-50: a block's weeks, held as one text ("1,3"), as numbers; an entry that isn't a whole
 * number passes through as typed, so the rules flag the block.
 */
function weeksOf(value: unknown): (number | string)[] {
    return datesOf(value).map((w) => (/^\d+$/.test(w) ? Number(w) : w));
}

/**
 * R45, DATA-50: the weeks numbered on the calendar, held as one text ("2026-12-14:2,2027-01-04:1"), as
 * { date, week }; one that can't be read is left out (the rules would skip it).
 */
function weekMarksOf(value: unknown): WeekMark[] {
    return datesOf(value).map((m) => m.split(':')).filter((m) => m.length === 2 && /^\d+$/.test(m[1])).map(([date, week]) => ({ date, week: Number(week) }));
}

/**
 * R64, R65, DATA-83: a room's need lines, held as JSON text: `needs`, the list, or nothing for blank or an empty list.
 * Text that isn't a list passes as it is, so the rules say "?" (R65), never a number.
 */
function needsOf(value: unknown): { needs?: NeedLine[] } {
    if (typeof value !== 'string' || !value.trim()) return {};
    let lines: unknown;
    try {
        lines = JSON.parse(value);
    } catch {
        lines = null;
    }
    // Text that can't be read is given to the rules as it is (the cast).
    if (!Array.isArray(lines)) return { needs: value as unknown as NeedLine[] };
    return lines.length ? { needs: lines as NeedLine[] } : {};
}

/**
 * A Salesforce Time as "HH:MM". It may arrive as "07:30:00.000Z" (no time zone is meant: a Time
 * field has none), "07:30:00", "07:30", or milliseconds after midnight. Blank stays null. A time
 * with seconds isn't trimmed to fit: it passes through so the rules refuse it (R11).
 */
export function wallClock(value: string | number | null | undefined): string | number | null {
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

const API_NAMES: Record<string, string> = {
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
    dayChange: 'Kvell_Day_Change__c',
    meeting: 'Kvell_Meeting__c',
    program: 'Kvell_Program__c',
    programDay: 'Kvell_Program_Day__c',
    messageTemplate: 'Kvell_Message_Template__c',
    calendarEvent: 'Kvell_Calendar_Event__c',
    roomAgeGroup: 'Kvell_Room_Age_Group__c',
    specialDayRoom: 'Kvell_Special_Day_Room__c'
};

const invert: (table: Record<string, string | number>) => Record<string, string> = (table) => Object.fromEntries(Object.entries(table).map(([k, v]) => [v, k]));
const WEEKDAY_NAMES = invert(WEEKDAYS);
const KIND_NAMES = invert(KINDS);
const DAY_KIND_NAMES = invert(DAY_KINDS);
// A block read with a repeat Kvell no longer offers is written back as it was (a Kvell file opened, FILE-11).
const REPEAT_NAMES = invert({ ...REPEATS, ...RETIRED_REPEATS });
const ROLE_NAMES = invert(ROLES);
const SOURCE_NAMES = invert(SOURCES);
const REQUEST_KIND_NAMES = invert(REQUEST_KINDS);
const STATUS_NAMES = invert(STATUSES);
const CHANNEL_NAMES = invert(CHANNELS);
const PAY_PERIOD_NAMES = invert(PAY_PERIODS);
const MESSAGE_STATUS_NAMES = invert(MESSAGE_STATUSES);
const MESSAGE_KIND_NAMES = invert(MESSAGE_KINDS);
const TEMPLATE_KIND_NAMES = invert(TEMPLATE_KINDS);
const channelName: (c: string) => string = (c) => own(CHANNEL_NAMES, c) ?? c;

/** "HH:MM" as a Salesforce Time value; blank clears it. */
function toTime(value: unknown): string | null {
    return value ? `${value}:00.000Z` : null;
}

// Each kind: its fields, from the rules' names to Salesforce's, with how a value is written.
const FIELDS: Record<string, Record<string, FieldMap>> = {
    center: {
        name: ['Name'], sheet: ['Sheet__c', (v) => v || null], openTime: ['Open_Time__c', toTime], closeTime: ['Close_Time__c', toTime],
        openWeekdays: ['Open_Weekdays__c', (days) => days.map((d: number) => own(WEEKDAY_NAMES, d) ?? d).join(';')],
        timeZone: ['Time_Zone__c'], words: ['Words__c', (w) => JSON.stringify(w)],
        absenceReasons: ['Absence_Reasons__c', (list) => list.join('\n')], leadRequired: null,
        channels: ['Channels__c', (list) => list.map(channelName).join(';')], defaultChannel: ['Default_Channel__c', channelName],
        kvellEmail: ['Kvell_Email__c', (v) => v || null],
        setupDone: ['Setup_Done__c', (list) => list.join(';') || null],
        draftsOff: ['Drafts_Off__c', (v) => Boolean(v)],
        tellRoom: ['Tell_Room__c', (v) => Boolean(v)],
        payrollHours: ['Hours_For_Payroll__c', (v) => Boolean(v)],
        payPeriod: ['Pay_Period__c', (v) => own(PAY_PERIOD_NAMES, v) ?? v],
        payPeriodFrom: ['Pay_Period_From__c'],
        breaksInTotals: ['Breaks_In_Totals__c', (v) => Boolean(v)],
        cycleWeeks: ['Cycle_Weeks__c'],
        noticeHours: ['Notice_Needed__c', (v) => v ?? null], formWords: ['Form_Words__c', (v) => v || null], noteRoomOut: ['Note_Room_Out__c', (v) => Boolean(v)],
        centerContact: ['Center_Contact__c', (v) => v || null], tellTeacher: ['Tell_Teacher__c', (v) => Boolean(v)],
        teachersEmail: ['Teachers_Email__c', (v) => Boolean(v)],
        formOff: ['Form_Off__c', (v) => Boolean(v)],
        weekMarks: ['Week_Marks__c', (list) => list.map((m: WeekMark) => `${m.date}:${m.week}`).join(',') || null]
    },
    ageGroup: { name: ['Name'], childrenPerTeacher: ['Children_Per_Teacher__c'], napChildrenPerTeacher: ['Nap_Children_Per_Teacher__c'] },
    room: {
        name: ['Name'], displayOrder: ['Display_Order__c'], active: ['Active__c'], childCount: ['Child_Count__c'],
        napStart: ['Nap_Start__c', toTime], napEnd: ['Nap_End__c', toTime],
        openTime: ['Open_Time__c', toTime], closeTime: ['Close_Time__c', toTime],
        // Text that couldn't be read as lines is written back as it was.
        needs: ['Needs__c', (v) => (Array.isArray(v) ? (v.length ? JSON.stringify(v) : null) : v || null)]
    },
    teacher: {
        name: ['Name'], role: ['Role__c', (r) => own(ROLE_NAMES, r) ?? r], active: ['Active__c'], firstDay: ['First_Day__c', (v) => v || null], inactiveFrom: ['Inactive_From__c', (v) => v || null],
        qualifiedLead: ['Qualified_As_Lead__c'], email: ['Email__c'], mobile: ['Mobile__c'], employeeNumber: ['Employee_Number__c'], preferredChannel: ['Preferred_Channel__c', channelName],
        // FILE-22: only a file's records carry this; the keeper refuses it in any other change (DATA-67).
        erased: ['Erased__c']
    },
    usualBlock: {
        teacherId: ['Teacher__c'], kind: ['Kind__c', (k) => own(KIND_NAMES, k) ?? k], roomId: ['Room__c'],
        weekday: ['Weekday__c', (d) => own(WEEKDAY_NAMES, d) ?? d], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime],
        effectiveFrom: ['Effective_From__c'], effectiveUntil: ['Effective_Until__c'],
        repeats: ['Repeats__c', (r) => own(REPEAT_NAMES, r) ?? r],
        dates: ['Dates__c', (list) => (datesOf(Array.isArray(list) ? list.join(',') : list).join(',') || null)],
        weeks: ['Weeks__c', (list) => (Array.isArray(list) ? list.join(',') : list) || null]
    },
    absence: {
        teacherId: ['Teacher__c'], date: ['Date__c'], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime], reason: ['Reason__c'],
        requestId: ['Request__c']
    },
    cover: {
        teacherId: ['Teacher__c'], roomId: ['Room__c'], programId: ['Program__c'], date: ['Date__c'], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime],
        standsInFor: ['Stands_In_For__c']
    },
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
        label: ['Name'], date: ['Date__c'], closed: ['Closed__c'], noNewTimeOff: ['No_New_Time_Off__c', (v) => Boolean(v)], openTime: ['Open_Time__c', toTime], closeTime: ['Close_Time__c', toTime],
        repeatUntil: ['Repeat_Until__c'], skippedDates: ['Skipped_Dates__c', (list) => (list.length ? list.join(',') : null)],
        fromCalendar: ['From_Calendar__c']
    },
    request: {
        teacherId: ['Teacher__c'], source: ['Source__c', (s) => own(SOURCE_NAMES, s) ?? s], kind: ['Kind__c', (k) => own(REQUEST_KIND_NAMES, k) ?? k],
        reason: ['Kind__c'],
        status: ['Status__c', (s) => own(STATUS_NAMES, s) ?? s], text: ['Text__c'], from: ['From__c'],
        startDate: ['Start_Date__c'], endDate: ['End_Date__c'], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime],
        checked: ['Checked__c'], replacesId: ['Replaces__c'], separate: ['Separate__c']
    },
    // DATA-49: one person in a meeting; a meeting of several is one of these each, sharing its key.
    meeting: {
        teacherId: ['Teacher__c'], name: ['Label__c'], key: ['Meeting_Key__c'],
        weekday: ['Weekday__c', (d) => own(WEEKDAY_NAMES, d) ?? d], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime],
        effectiveFrom: ['Effective_From__c'], effectiveUntil: ['Effective_Until__c'],
        repeats: ['Repeats__c', (x) => own(REPEAT_NAMES, x) ?? x],
        dates: ['Dates__c', (list) => (datesOf(Array.isArray(list) ? list.join(',') : list).join(',') || null)],
        weeks: ['Weeks__c', (list) => (Array.isArray(list) ? list.join(',') : list) || null]
    },
    // DATA-48: a break or planning time changed for one date; blank times skip the usual one it names by its usual times.
    dayChange: {
        teacherId: ['Teacher__c'], date: ['Date__c'], kind: ['Kind__c', (k) => own(DAY_KIND_NAMES, k) ?? k], switchKey: ['Switch_Key__c'],
        usualStart: ['Usual_Start_Time__c', toTime], usualEnd: ['Usual_End_Time__c', toTime], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime]
    },
    // Who marked it fine and when are Salesforce's to record (CreatedBy, CreatedDate), never written here.
    override: { roomId: ['Room__c'], date: ['Date__c'], start: ['Start_Time__c', toTime], end: ['End_Time__c', toTime], note: ['Note__c'] },
    // Who sent it and when are Salesforce's to record (KvellController.sendMessages), never written here.
    message: {
        teacherId: ['Teacher__c'], date: ['Date__c'], subject: ['Subject__c'], body: ['Body__c'], kvellText: ['Kvell_Text__c'], before: ['Before__c'],
        status: ['Status__c', (s) => own(MESSAGE_STATUS_NAMES, s) ?? s], channel: ['Channel__c', channelName], kind: ['Kind__c', (k) => own(MESSAGE_KIND_NAMES, k) ?? k],
        edited: ['Edited__c'], editedBy: ['Edited_By__c'], changedSinceEdit: ['Changed_Since_Edit__c'], result: ['Result__c']
    },
    // DATA-38 (D116): a message's wording; its own fill-in fields are kept one per line.
    messageTemplate: {
        name: ['Name'], kind: ['Kind__c', (k) => own(TEMPLATE_KIND_NAMES, k) ?? k], subject: ['Subject__c', (v) => v || null], body: ['Body__c'],
        fields: ['Fields__c', (list) => (list.length ? list.join('\n') : null)]
    },
    // SETUP-155 (D158): an event a school-calendar file added days for, in one school year.
    calendarEvent: {
        name: ['Name'], key: ['Event_Key__c'], first: ['First_Day__c'], last: ['Last_Day__c'],
        eventPrint: ['Event_Print__c'], datesPrint: ['Dates_Print__c']
    },
    // A link's own record, for a center loaded whole (core/preview/asRecords.js); a change sets links through the door (toDoorSteps).
    roomAgeGroup: { roomId: ['Room__c'], ageGroupId: ['Age_Group__c'] },
    specialDayRoom: { specialDayId: ['Special_Day__c'], roomId: ['Room__c'] }
};

/**
 * A record in the rules' shape as Salesforce fields, for Kvell's door: { apiName, fields },
 * with Id in fields when it already exists. Only the keys present are written; null clears a field.
 * Links (a room's ageGroupIds, a special day's roomIds) aren't fields: the door sets them (toDoorSteps).
 */
export function toRecordFields(kind: string, record: { id?: unknown, [field: string]: unknown }): { apiName: string, fields: Record<string, unknown> } {
    const map = own(FIELDS, kind);
    if (!map) throw new Error(`Not a kind Kvell saves: ${kind}`);
    const fields: Record<string, unknown> = record.id ? { Id: record.id } : {};
    for (const [key, value] of Object.entries(record)) {
        const target = own(map, key);
        if (!target || value === undefined) continue;
        const [name, write] = target;
        fields[name] = value === null || !write ? value : write(value);
    }
    return { apiName: own(API_NAMES, kind) as string, fields };
}

/** The Salesforce object a kind is saved in. */
export function apiNameOf(kind: string): string | undefined {
    return own(API_NAMES, kind);
}

// ---------- Kvell's one door for changes (HIST) ----------

const LINK_KINDS: Record<string, [string, string]> = { room: ['ageGroupIds', 'roomAgeGroups'], specialDay: ['roomIds', 'specialDayRooms'] };

/**
 * HIST-1: a change from a screen as steps for Kvell's door (KvellController.applyChange): a cover;
 * a record made (with a ref that later steps name as "@ref"), changed or removed, each with the
 * name a refusal uses; and a room's age groups or a special day's rooms as the links wanted, which
 * the door works out from what Salesforce holds (DATA-6). Fields are Salesforce's (toRecordFields).
 */
export function toDoorSteps(change: Change | null | undefined, data: Records | null | undefined): Record<string, unknown>[] {
    if (change?.type === 'addCover') {
        // An addCover change always carries its cover (kvellCoverSession, kvellTeacherWeek).
        const { teacherId, roomId, programId, date, start, end } = change.cover as Fields;
        // ACT-67: a cover for a special program names it instead of a room.
        const cover = programId ? { op: 'cover', ref: 'cover', teacherId, programId, date, start, end } : { op: 'cover', ref: 'cover', teacherId, roomId, date, start, end };
        // ACT-83 (D195, R43): a break or planning time the admin chose to skip for the cover goes with it, in one change.
        const dayChanges = change.dayChanges as Change[] | undefined;
        return dayChanges?.length ? [cover, ...toDoorSteps({ type: 'saveRecords', changes: dayChanges }, data)] : [cover];
    }
    if (change?.type === 'standIn') {
        // R38, ACT-76 (D163): one person put in an absent teacher's place for the whole day: a cover for each
        // piece of that teacher's day, each naming them, in one change, so it is saved and undone as one.
        // ACT-78: each carries the absent teacher's blocks the day was worked out from, so the door sees one removed since.
        // A standIn change always carries its stand-in (kvellStandIn).
        const { teacherId, standsInFor, date, pieces, blockIds } = change.standIn as Fields;
        // A stand-in's pieces are its stretches, as kvellStandIn sends them.
        return ((pieces ?? []) as { programId?: Id, roomId?: Id, start: string, end: string }[]).map((p, i) => ({
            op: 'cover', ref: `cover${i}`, teacherId, ...(p.programId ? { programId: p.programId } : { roomId: p.roomId }), date, start: p.start, end: p.end, standsInFor,
            standInBlocks: blockIds ?? []
        }));
    }
    if (change?.type === 'whoOpens') {
        const what = change.add ? { add: change.add.id } : change.remove ? { remove: change.remove.id } : { everyone: change.everyone };
        return [{ op: 'whoOpens', o: apiNameOf('center'), id: data?.center?.id, name: recordName({ kind: 'center' }, data), ...what }];
    }
    const steps: Record<string, unknown>[] = [];
    partsOf(change).forEach((part, i) => {
        const name = recordName(part, data);
        // IMPORT-15: an imported record's file and row go with each of its steps, for the history.
        const row = rowWords(part);
        const from = row ? { from: row } : {};
        if (part.type === 'removeRecord') {
            steps.push({ op: 'delete', o: apiNameOf(part.kind), id: part.id, name, ...from });
            return;
        }
        // Typed as before: for a kind with no links `{ [linkKey]: wanted }` takes out a field named "undefined", which no record has (the cast).
        const [linkKey, linkKind] = (own(LINK_KINDS, part.kind) ?? []) as [string, string];
        const { [linkKey]: wanted, ...rest } = part.record ?? {};
        const { apiName, fields } = toRecordFields(part.kind, rest);
        const { Id: id, ...values } = fields;
        const ref = `r${i}`;
        steps.push(id ? { op: 'update', o: apiName, id, fields: values, name, ...from } : { op: 'create', o: apiName, ref, fields: values, name, ...from });
        if (linkKind && Array.isArray(wanted)) steps.push({ op: 'links', kind: linkKind, parent: id ?? `@${ref}`, wanted, name, ...from });
    });
    return steps;
}

const BACK: Record<string, [string, string]> = {
    Kvell_Cover__c: ['cover', 'covers'], Kvell_Usual_Block__c: ['usualBlock', 'usualBlocks'], Kvell_Absence__c: ['absence', 'absences'],
    Kvell_Day_Change__c: ['dayChange', 'dayChanges'], Kvell_Meeting__c: ['meeting', 'meetings']
};

/**
 * HIST-9: what an undo did (the door's `touched`: [{ o, id, op, after }]) as a change in the
 * screens' shape, so the teachers it moves get their messages drafted as for any change (R15,
 * MSG-7). A special day is given whole from the records held after the reload.
 */
export function undoneAsChange(touched: Touched[] | null | undefined, after: Records | null | undefined): Change {
    const changes: Change[] = [];
    for (const t of touched ?? []) {
        if (t.o === 'Kvell_Special_Day__c') {
            const day = (after?.center?.specialDays ?? []).find((d) => d.id === t.id);
            // A held special day goes back as the fields a saveRecord carries.
            changes.push(t.op === 'delete' ? { type: 'removeRecord', kind: 'specialDay', id: t.id } : { type: 'saveRecord', kind: 'specialDay', record: (day ?? { id: t.id }) as Fields });
            continue;
        }
        const back = own(BACK, t.o);
        if (!back) continue;
        if (t.op === 'delete') changes.push({ type: 'removeRecord', kind: back[0], id: t.id });
        // back[1] names one of toCenterData's lists, which holds the one record read just here.
        else changes.push({ type: 'saveRecord', kind: back[0], record: ((toCenterData({ [back[1]]: [{ Id: t.id, ...t.after }] }) as Record<string, unknown>)[back[1]] as Fields[])[0] });
    }
    return { type: 'saveRecords', changes };
}
