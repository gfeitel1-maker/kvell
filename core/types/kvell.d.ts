/**
 * Kvell's types, for the TypeScript checker only (`npm run types`, tsconfig.json): nothing here is built or deployed.
 * A screen names these with `import type { Records, DayPlan } from 'kvell/types'`.
 *
 * The records are the rules input (docs/data.md, "Rules input"); the answers are what the rules' doorway
 * (core/screens/lwc/kvellRules) gives back. Times are "HH:MM" in the center's own wall-clock time, dates
 * "YYYY-MM-DD", weekdays 1 (Monday) to 7 (Sunday). Records come from people and files, so a field may be
 * missing or not what it should be: the rules say so as a problem (docs/rules.md, "Problem kinds"),
 * and these types say what a record should hold, not what it is promised to.
 */

/** "YYYY-MM-DD". */
export type DateText = string;
/** "HH:MM", in the center's own wall-clock time. */
export type TimeText = string;

// ACT-7. Targets are exclusive. Access and revision are supplied separately by the host.
type CoverInterval = Stretch & { date: DateText };
export type SchoolCover = CoverInterval & { teacherId: Id } &
    ({ roomId: Id, programId?: never } | { programId: Id, roomId?: never });
export type StaffingCover = CoverInterval & { kind: 'group' | 'post', person: number, target: number };
export type AssignCover = Readonly<SchoolCover | StaffingCover>;
export type Id = string;

/** From one date to another, both included. */
export interface DateRange {
    from: DateText;
    to: DateText;
}

/** What every screen shares from the doorway: frozen all through, so no screen can change it for the others (ACT-15). */
export type Frozen<T> = T extends (...args: never[]) => unknown
    ? T
    : T extends readonly (infer U)[]
      ? readonly Frozen<U>[]
      : T extends object
        ? { readonly [K in keyof T]: Frozen<T[K]> }
        : T;

// ---------- the records (docs/data.md, "Rules input") ----------

export interface SpecialDay {
    id: Id;
    date: DateText;
    label?: string;
    closed?: boolean;
    /** R47: no new time off is taken for it (the teacher form refuses, except sick time). */
    noNewTimeOff?: boolean;
    openTime?: TimeText | null;
    closeTime?: TimeText | null;
    repeatUntil?: DateText | null;
    skippedDates?: DateText[];
    /** The mark of the school-calendar event the day was added from; null when added by hand (D158). */
    fromCalendar?: string | null;
    roomIds?: Id[];
}

export interface Center {
    id?: Id;
    name?: string;
    openTime?: TimeText;
    closeTime?: TimeText;
    openWeekdays?: number[];
    timeZone?: string;
    specialDays?: SpecialDay[];
    /** Turns on the lead check (R13a); off by default (D74). */
    leadRequired?: boolean;
    /** The center's own absence reasons, for Record absence (screens only; the rules don't read them). */
    absenceReasons?: unknown[];
    /** The first setup's items marked done, by key (SETUP-181; screens only; the rules don't read them). */
    setupDone?: string[];
    /** How the center sends messages to teachers, and the one used when a teacher's own isn't set up (D29, R19; screens only). */
    channels?: string[];
    defaultChannel?: string | null;
    /** Kvell's own email address, where time-off emails are forwarded (ACCESS-36, LEAVE-61; screens only). */
    kvellEmail?: string | null;
    /** True: Kvell drafts no message to a teacher about a change (D185, MSG-61; screens only). */
    draftsOff?: boolean;
    /** True: a cover also drafts a message to the room's other teachers that day (D198, MSG-500; screens only). */
    tellRoom?: boolean;
    /** True: Time off works out hours for payroll (D199, SETUP-500; screens only). */
    payrollHours?: boolean;
    /** D199: how long a pay period is; weekly when missing. */
    payPeriod?: PayPeriod | null;
    /** D199: the first day of one pay period, for weekly and every two weeks. */
    payPeriodFrom?: DateText | null;
    /** D199: breaks added to the worked totals. */
    breaksInTotals?: boolean;
    /** DATA-63 (D235, D280): the center's last ID number Kvell made (at most 15 digits), one for the whole center, kept by the door apart from every location (read from the file's `idLast` list); carried by the Kvell file. */
    lastIdNumber?: number | null;
    /** R45 (D197): how many weeks the usual schedules repeat over, 1 to 8; missing or 1 is every week. */
    cycleWeeks?: number | null;
    /** R45: the weeks the admin numbered on the calendar; Kvell counts on from the last one before a date. */
    weekMarks?: WeekMark[];
    /** R47: the hours' notice time off other than sick time needs; null or missing for none. */
    noticeHours?: number | null;
    /** R47: the center's own words the teacher form says after a refusal; null says "Please contact the office." */
    formWords?: string | null;
    /** R47: Time off notes when another teacher in the room is out then; off by default. */
    noteRoomOut?: boolean;
    /** LEAVE-81: who a teacher talks to about time off not approved; null says "the office". */
    centerContact?: string | null;
    /** MSG-66: Accept and Not approved draft a message to the teacher; off by default. */
    tellTeacher?: boolean;
    /** LEAVE-82: Kvell's email address takes requests from teachers' own addresses; off by default. */
    teachersEmail?: boolean;
    /** FORM-24: the teacher form takes no requests here; off by default. */
    formOff?: boolean;
}

/** D199: a center's pay period. */
export type PayPeriod = 'weekly' | 'twoWeeks' | 'twiceMonthly' | 'monthly';

/** R45: a week numbered on the calendar ("This is week 2"): the week's Monday and its number. */
export interface WeekMark {
    date: DateText;
    week: number;
}

export interface AgeGroup {
    id: Id;
    name?: string;
    childrenPerTeacher?: number;
    /** Blank (null): the same as awake; the rules read only a number of 1 or more. */
    napChildrenPerTeacher?: number | null;
}

export interface Room {
    id: Id;
    name?: string;
    /** Blank (null) sorts as 0 (R35). */
    displayOrder?: number | null;
    /** Missing means active. */
    active?: boolean;
    childCount?: number;
    napStart?: TimeText | null;
    napEnd?: TimeText | null;
    ageGroupIds?: Id[];
    /** The room's own hours (ROOMS-40); none: the center's. */
    openTime?: TimeText | null;
    closeTime?: TimeText | null;
    /** R64: what it needs beside its children and age groups, line by line. Nothing sends any yet. */
    needs?: NeedLine[];
}

/** R64: one line of what a room needs: when (blank: always, while it is open), and any of the last three. */
export interface NeedLine {
    /** Shown, never judged. */
    name?: string;
    /** None: every day the center opens. */
    weekdays?: number[];
    from?: DateText | null;
    until?: DateText | null;
    start?: TimeText | null;
    end?: TimeText | null;
    /** Never fewer people than this. */
    atLeast?: number | null;
    /** A ratio, in place of the usual one. */
    childrenPerPerson?: number | null;
    /** A number of children, in place of the room's own. */
    children?: number | null;
}

export interface DailyCount {
    id: Id;
    roomId: Id;
    date: DateText;
    count: number;
    source?: string;
}

export type Role = 'lead' | 'assistant' | 'float' | 'substitute' | 'admin';

export interface PlacementFacts {
    /** One-based working weeks provided by a seasonal installation. */
    workingWeeks?: readonly number[];
    otherRole?: boolean;
    preference?: string;
    certifications?: readonly string[];
}

export interface Teacher {
    placementFacts?: PlacementFacts;
    id: Id;
    name?: string;
    role?: Role | string;
    /** Qualified as lead, apart from the role (D74, TEACH-1; Qualified_As_Lead__c, as kvellRecords reads it; screens only). */
    qualifiedLead?: boolean;
    /** Missing means active. */
    active?: boolean;
    /** DATA-68: the first day they count as active; missing or blank means always. Held only when there is one. */
    firstDay?: DateText | null;
    inactiveFrom?: DateText | null;
    email?: string;
    mobile?: string;
    /** DATA-63 (D235, D280): the teacher's ID number, one for the whole center (Employee_Number__c keeps D230's name; made by Kvell or typed; screens: the card and the hours). */
    employeeNumber?: string | null;
    /** The channel the teacher's messages go by (D29, R19; screens only). */
    preferredChannel?: string | null;
    /** DATA-67 (D282): their details were erased; they read "Former teacher", with no email, mobile or ID number (Erased__c; screens only). */
    erased?: boolean;
}

export type BlockKind = 'room' | 'break' | 'planning' | 'onShift' | 'available';

export interface UsualBlock {
    id: Id;
    teacherId: Id;
    kind: BlockKind;
    roomId?: Id | null;
    /** Null on chosen dates. */
    weekday?: number | null;
    start: TimeText;
    end: TimeText;
    effectiveFrom?: DateText | null;
    effectiveUntil?: DateText | null;
    /** R36; a block saved under D154 may still read 'every2' to 'every4', which never applies (DATA-46). */
    repeats?: 'weekly' | 'dates' | string;
    /**
     * R36: the chosen dates. Screens get them split into a list (kvellRecords); the rules also read them as
     * the one text Salesforce stores, separated by commas, semicolons, spaces or line breaks, as the memory
     * door's ruleBlock passes them.
     */
    dates?: DateText[];
    /** R45: the weeks of the center's cycle it is in (none: every week); read as a list or one text ("1,3"). */
    weeks?: WeekRead[];
    note?: string;
}

export interface Absence {
    id: Id;
    teacherId: Id;
    date: DateText;
    /** Both blank: the whole day. */
    start?: TimeText | null;
    end?: TimeText | null;
    /** Never read by the rules (D25). */
    reason?: string;
    /** The request whose Accept recorded it (LEAVE-27); none for one recorded by hand. Never read by the rules. */
    requestId?: Id | null;
}

/** A message to a teacher (R18), as kvellRecords reads it. Never read by the rules. */
export interface Message {
    id: Id;
    teacherId?: Id | null;
    /** None for one the admin wrote about no day (MSG-49). */
    date?: DateText | null;
    subject?: string;
    body?: string;
    kvellText?: string;
    before?: string;
    status?: string | null;
    channel?: string | null;
    kind?: string;
    edited?: boolean;
    editedBy?: Id | null;
    editedByName?: string | null;
    changedSinceEdit?: boolean;
    sentAt?: string | null;
    sentBy?: string | null;
    result?: string;
}

/** The center's wording for Kvell's drafts, or a ready-made message (D116, DATA-38), as kvellRecords reads it. Never read by the rules. */
export interface MessageTemplate {
    id: Id;
    name?: string;
    /** 'change', 'update' or 'back' (the wording of Kvell's own drafts), or 'own' (a ready-made message). */
    kind?: string;
    subject?: string;
    body?: string;
    /** A ready-made message's own fill-in fields. */
    fields?: string[];
}

/** A time-off request (D65), as kvellRecords reads it. Never read by the rules. */
export interface LeaveRequest {
    id: Id;
    teacherId?: Id | null;
    source?: string | null;
    kind?: string | null;
    /** The center's own reason, as it is (DATA-28). */
    reason?: string | null;
    status?: string | null;
    text?: string | null;
    from?: string | null;
    startDate?: DateText | null;
    endDate?: DateText | null;
    /** Both blank: the whole day. */
    start?: TimeText | null;
    end?: TimeText | null;
    checked?: boolean;
    /** The earlier request this one changes (LEAVE-27). */
    replacesId?: Id | null;
    separate?: boolean;
    added?: string | null;
}

export interface Cover {
    id: Id;
    teacherId: Id;
    roomId?: Id | null;
    /** In place of roomId, for a cover of a special program (R29). */
    programId?: Id | null;
    date: DateText;
    start: TimeText;
    end: TimeText;
    /** The absent teacher whose place a whole-day stand-in takes (R38). */
    standsInFor?: Id | null;
}

/** A teacher's break or planning time changed for one date only (D195, R43, DATA-48). */
export interface DayChange {
    id: Id;
    teacherId: Id;
    date: DateText;
    /** 'break' or 'planning'; 'hours', the teacher's hours for the day (a shift switch, R46, D203). */
    kind: string;
    /** R46: the key the people of one shift switch share; none for a break or planning change. */
    switchKey?: string | null;
    /** The usual times of the break or planning time it moves or skips (for hours, the teacher's usual hours that
     * day); none for one added for the day (D198). */
    usualStart?: TimeText | null;
    usualEnd?: TimeText | null;
    /** Both blank: the block it names is skipped that day. */
    start?: TimeText | null;
    end?: TimeText | null;
}

/**
 * One person in a meeting (D195, R44, DATA-49): out of their room, and not free to cover, for its time on
 * its days. A meeting of several people is one of these each, sharing `key`; it repeats as a usual block does.
 */
export interface Meeting {
    id: Id;
    teacherId: Id;
    /** The meeting's name, such as "Staff meeting". */
    name?: string | null;
    /** Joins one meeting's people. */
    key?: string | null;
    /** Null on chosen dates. */
    weekday?: number | null;
    start: TimeText;
    end: TimeText;
    effectiveFrom?: DateText | null;
    effectiveUntil?: DateText | null;
    repeats?: 'weekly' | 'dates' | string;
    dates?: DateText[];
    /** R45: a weekly meeting's weeks of the center's cycle (none: every week), as a usual block's. */
    weeks?: WeekRead[];
}

export interface Program {
    id: Id;
    name?: string;
    active?: boolean;
    roomId?: Id | null;
    place?: string;
    start?: TimeText;
    end?: TimeText;
    ageGroupId?: Id | null;
    /**
     * Blank: null, as Salesforce keeps it and the keeper in Rust on Cloudflare stores it (DATA-47, D177);
     * '' on Windows, whose memoryDoor still keeps a blank so. '' goes once Windows moves to Rust.
     */
    childCount?: number | null | '';
    staffNeeded?: number | null | '';
}

export interface ProgramDay {
    id: Id;
    programId: Id;
    date: DateText;
    repeatUntil?: DateText | null;
    skippedDates?: DateText[];
    start?: TimeText | null;
    end?: TimeText | null;
}

/** R61: a time a person can't be here on a date; the whole day is "00:00" to "24:00". */
export interface NotHere {
    teacherId: Id;
    date: DateText;
    start: TimeText;
    end: TimeText;
}

/** R63: when a person is taken from a date on, in a form to keep. */
export interface TakenFrom {
    teacherId: Id;
    version: number;
    stretches: { from: DateText; to: DateText | null; weeks: { start: TimeText; end: TimeText }[][][] }[];
    days: { date: DateText; times: { start: TimeText; end: TimeText }[] }[];
}

/** A center's records, as the rules take them. A data set is never changed in place: a change makes a new one. */
export interface Records {
    requestPlacements?: Readonly<Record<Id, { person: Id; date: string; place: string }>>;
    center?: Center;
    ageGroups?: AgeGroup[];
    rooms?: Room[];
    dailyCounts?: DailyCount[];
    teachers?: Teacher[];
    usualBlocks?: UsualBlock[];
    absences?: Absence[];
    /** When a person can't be here (R61): they count nowhere then. */
    notHere?: NotHere[];
    /** SHOW-823: whose `notHere` times may be a little old (from the door; not read by the rules). */
    mayHaveChanged?: Id[];
    covers?: Cover[];
    /** One-day changes to breaks and planning time (R43). */
    dayChanges?: DayChange[];
    meetings?: Meeting[];
    programs?: Program[];
    programDays?: ProgramDay[];
    /** The words to show: the center's own and its sheet's (kvellWords.wordsFor; not read by the rules). Never saved. */
    words?: Record<string, string>;
    /** What the center typed as its own words, the only ones saved (KIND-4). None in records built by hand: `words` is. */
    ownWords?: Record<string, string>;
    /** Time-off requests (Kvell_Request__c; not read by the rules). */
    requests?: LeaveRequest[];
    /** Messages to teachers (R18): drafts, and those sent or failed lately (not read by the rules). */
    messages?: Message[];
    /** The center's message wording (D116; not read by the rules). */
    messageTemplates?: MessageTemplate[];
    /** The dates the dated records were read for, both included (ACT-2); none: a data set built whole. */
    range?: DateRange | null;
    /** Anything else the screens carry with the records not named above). */
    [more: string]: unknown;
}

// ---------- the records as read (kvellRecords.toCenterData) ----------
// What toCenterData gives from Salesforce's lists (or a door's), field for field: more than Records says,
// since an odd value stored by hand passes through as it came, for the rules to flag (DATA-2, R11).
// Type aliases, not interfaces, so each fits where any fields may be (Records, Fields).

/** A time as read: "HH:MM"; null when blank; an odd value (seconds, a number of milliseconds not on the minute) as it came. */
export type TimeRead = TimeText | number | null;
/** A weekday as read: 1 (Monday) to 7; a value Kvell doesn't know as it came. */
export type WeekdayRead = number | string;
/** R45: a week of the cycle as read; an entry that isn't a whole number passes through as typed, so the rules flag it. */
export type WeekRead = number | string;

/** Read as the rules' own records; an alias (Omit of nothing) so it fits where any fields may be. */
export type AgeGroupRead = Omit<AgeGroup, never>;
export type MessageRead = Omit<Message, never>;
export type MessageTemplateRead = Omit<MessageTemplate, never>;

export type SpecialDayRead = Omit<SpecialDay, 'openTime' | 'closeTime' | 'skippedDates' | 'roomIds' | 'closed' | 'noNewTimeOff'> & {
    closed: boolean;
    noNewTimeOff: boolean;
    openTime: TimeRead;
    closeTime: TimeRead;
    repeatUntil: DateText | null;
    skippedDates: DateText[];
    fromCalendar: string | null;
    roomIds: Id[];
};

export type CenterRead = Omit<Center, 'openTime' | 'closeTime' | 'openWeekdays' | 'specialDays' | 'absenceReasons' | 'setupDone' | 'channels' | 'defaultChannel' | 'draftsOff' | 'tellRoom' | 'cycleWeeks' | 'weekMarks' | 'noticeHours' | 'formWords' | 'noteRoomOut' | 'centerContact' | 'tellTeacher' | 'teachersEmail' | 'formOff' | 'payrollHours' | 'payPeriod' | 'payPeriodFrom' | 'breaksInTotals'> & {
    absenceReasons: string[];
    openTime: TimeRead;
    closeTime: TimeRead;
    /** None when the center has none saved. */
    openWeekdays?: WeekdayRead[];
    channels: string[];
    defaultChannel: string | null;
    setupDone: string[];
    draftsOff: boolean;
    tellRoom: boolean;
    payrollHours: boolean;
    payPeriod: PayPeriod;
    payPeriodFrom: DateText | null;
    breaksInTotals: boolean;
    lastIdNumber: number | null;
    cycleWeeks: number;
    weekMarks: WeekMark[];
    noticeHours: number | null;
    formWords: string | null;
    noteRoomOut: boolean;
    centerContact: string | null;
    tellTeacher: boolean;
    teachersEmail: boolean;
    formOff: boolean;
    specialDays: SpecialDayRead[];
};

export type RoomRead = Omit<Room, 'napStart' | 'napEnd' | 'openTime' | 'closeTime' | 'ageGroupIds'> & {
    napStart: TimeRead;
    napEnd: TimeRead;
    openTime: TimeRead;
    closeTime: TimeRead;
    ageGroupIds: Id[];
};

export type TeacherRead = Omit<Teacher, 'inactiveFrom' | 'qualifiedLead' | 'preferredChannel'> & {
    inactiveFrom: DateText | null;
    qualifiedLead: boolean;
    preferredChannel: string | null;
};

export type UsualBlockRead = Omit<UsualBlock, 'kind' | 'weekday' | 'start' | 'end' | 'repeats' | 'dates' | 'weeks'> & {
    /** A kind Kvell doesn't know passes through as it came. */
    kind: BlockKind | string;
    /** None on chosen dates: null in memory, missing from Salesforce. */
    weekday?: WeekdayRead | null;
    start: TimeRead;
    end: TimeRead;
    repeats: string;
    dates: DateText[];
    weeks: WeekRead[];
};

export type AbsenceRead = Omit<Absence, 'start' | 'end'> & {
    start: TimeRead;
    end: TimeRead;
};

export type CoverRead = Omit<Cover, 'start' | 'end'> & {
    start: TimeRead;
    end: TimeRead;
};

export type ProgramRead = Omit<Program, 'start' | 'end'> & {
    roomId: Id | null;
    place: string;
    start: TimeRead;
    end: TimeRead;
    ageGroupId: Id | null;
    childCount: number | null | '';
    staffNeeded: number | null | '';
};

export type ProgramDayRead = Omit<ProgramDay, 'start' | 'end'> & {
    repeatUntil: DateText | null;
    skippedDates: DateText[];
    start: TimeRead;
    end: TimeRead;
};

/** A room marked fine for a time (R20), with who marked it and when. */
export type OverrideRead = {
    id: Id;
    roomId: Id;
    date: DateText;
    start: TimeRead;
    end: TimeRead;
    note: string;
    by: string;
    byId: Id | null;
    at: string | null;
};

export type MeetingRead = Omit<Meeting, 'start' | 'end' | 'weekday' | 'repeats' | 'dates'> & {
    weekday?: WeekdayRead | null;
    start: TimeRead;
    end: TimeRead;
    repeats: string;
    dates: DateText[];
};
export type DayChangeRead = Omit<DayChange, 'start' | 'end' | 'usualStart' | 'usualEnd'> & {
    usualStart: TimeRead;
    usualEnd: TimeRead;
    start: TimeRead;
    end: TimeRead;
};

export type LeaveRequestRead = Omit<LeaveRequest, 'start' | 'end'> & {
    start: TimeRead;
    end: TimeRead;
    checked: boolean;
    separate: boolean;
};

/** An event of the school calendar a file added days for (SETUP-155, D158). Never shown; not read by the rules. */
export type CalendarEventRead = {
    id: Id;
    name: string;
    key: string;
    first: DateText | null;
    last: DateText | null;
    eventPrint: string;
    datesPrint: string;
};

/** One location's records, every list there (empty when it has none), and the link records' own ids. */
export type CenterData = {
    center: CenterRead;
    /** The words to show: the center's own and its sheet's (kvellWords.wordsFor). */
    words: Record<string, unknown>;
    /** The center's own words, as stored (kvellWords.parseWords). */
    ownWords: Record<string, unknown>;
    ageGroups: AgeGroupRead[];
    rooms: RoomRead[];
    teachers: TeacherRead[];
    usualBlocks: UsualBlockRead[];
    absences: AbsenceRead[];
    covers: CoverRead[];
    dayChanges: DayChangeRead[];
    meetings: MeetingRead[];
    programs: ProgramRead[];
    programDays: ProgramDayRead[];
    overrides: OverrideRead[];
    requests: LeaveRequestRead[];
    messages: MessageRead[];
    messageTemplates: MessageTemplateRead[];
    calendarEvents: CalendarEventRead[];
    links: LinksRead;
};

/** The link records' own ids, so a change to a room's age groups or a special day's rooms touches only the links that changed. */
export type LinksRead = {
    roomAgeGroups: RoomAgeGroupLink[];
    specialDayRooms: SpecialDayRoomLink[];
};
export type RoomAgeGroupLink = {
    id: Id;
    roomId: Id;
    ageGroupId: Id;
};
export type SpecialDayRoomLink = {
    id: Id;
    specialDayId: Id;
    roomId: Id;
};

// ---------- the doorway's answers ----------
// Each holds exactly the fields the rules in Rust give (scripts/types.test.js compares them with real
// answers), so a misspelt field is an error, not an unknown.

/** A problem the rules report (docs/rules.md, "Problem kinds"): its kind, its rule, and whatever it names. */
export interface Problem {
    kind: string;
    [names: string]: unknown;
}

export interface Hours {
    open: TimeText;
    close: TimeText;
}

export interface Stretch {
    start: TimeText;
    end: TimeText;
}

/** How many staff a place needs over a stretch. */
export interface NeedAt extends Stretch {
    /** null when it can't be worked out (R6: shown as "?"). */
    need: number | null;
    /** R64: the name of the need line that makes it so, on a stretch of `required` where a line with days, dates or hours does ("" for one with no name). */
    by?: string;
}

/** How many it needs and has over a stretch. */
export interface StaffingAt extends NeedAt {
    have: number;
    /** R20: the override marking this stretch fine, when one does (its overrideId in `overrides`). */
    overrideId?: Id;
}

/** A stretch where a place is short, and by how many. */
export interface ShortAt extends Stretch {
    short: number;
}

/** R21: an override that applies today, with who marked it and why. */
export interface Override extends Stretch {
    overrideId: Id;
    until: TimeText;
    by: string;
    note: string;
}

export type PlaceStretch = Stretch & { roomId: Id };
export type CoverageOpening = PlaceStretch & ShortAt;

// D360. Hours belong to gaps and shifts. A card carries identity only.
export type CoveragePerson = Readonly<{
    id?: Id;
    name: string;
    note?: never;
    duty?: never;
    status?: never;
    start?: never;
    end?: never;
}>;

/** A room or a special program on the day planned. */
export interface PlannedPlace {
    staffNames?: CoveragePerson[];
    kind: string;
    /** The room's id, or a special program's own (R27): the rules always write it. */
    roomId: Id;
    programId?: Id;
    programDayId?: Id;
    name?: string;
    place?: string;
    ageGroupId?: Id | null;
    staffNeeded?: number | null;
    hours: Hours | null;
    children?: number | null;
    needUnknown: string | null;
    required: NeedAt[];
    staffing: StaffingAt[];
    under: ShortAt[];
    overrides: Override[];
    /** R13a: needs a teacher but no lead is present. */
    noLead: Stretch[];
}

/** Where a teacher is over a stretch of the day planned. */
export interface Segment extends Stretch {
    place: string;
    roomId?: Id;
    coverId?: Id;
    /** The places when they are in two at once (doubleBooked). */
    roomIds?: Id[];
    /** R43: the one-day change a break or planning time comes from. */
    dayChangeId?: Id;
    /** R44: the meeting a meeting comes from. */
    meetingId?: Id;
}

export interface PlannedTeacher {
    teacherId: Id;
    scheduled: boolean;
    homeRoomId: Id | null;
    segments: Segment[];
}

/** A day planned (R1 to R38). */
export interface DayPlan {
    date: DateText;
    closed: boolean;
    hours: Hours | null;
    rooms: PlannedPlace[];
    teachers: PlannedTeacher[];
    problems: Problem[];
}

/** Where a teacher is over a stretch, said as a status. */
export interface Fact extends Stretch {
    status: string;
    roomId?: Id;
    placeId?: Id;
}

/** What taking a teacher away does to the place they leave. */
export interface Effect extends Stretch {
    roomId: Id;
    kind: 'under' | 'noLead';
    short?: number;
}

/** Someone who could cover a stretch (R14). */
export interface CoverOption {
    teacherId: Id;
    name: string;
    facts: Fact[];
    effects: Effect[];
    /** R37: when they can be called in. */
    available: Stretch[];
}

/** R14, R11: { refused, options }; refused is why the stretch can't be asked about, or null. */
export interface CoverAnswer {
    refused: string | null;
    options: CoverOption[];
}

/** A piece of an absent teacher's day, in one place. */
export interface StandInPiece extends Stretch {
    roomId?: Id;
    programId?: Id;
}

/** A piece a stand-in can't take, and why. */
export interface StandInMiss extends StandInPiece {
    why: string;
}

export interface StandInOption extends CoverOption {
    role: string;
    out: Stretch[];
    takes: StandInPiece[];
    misses: StandInMiss[];
}

/**
 * R39 (D174): an absence's times as they count that day: both null for a whole day; `oneTime` when it
 * had only one of its two times (`given`), counted as the whole shift it falls in (`shift`) or, with no
 * shift that way, to the day's end ("24:00") or from its start ("00:00").
 */
export interface AbsenceTimes {
    start: TimeText | null;
    end: TimeText | null;
    /** `cover`: the shift counted is the teacher's covers holding the time (no usual block that day). */
    oneTime: { given: 'start' | 'end'; shift: boolean; cover: boolean } | null;
}

/**
 * R40 (D175): one usual shift of an absent teacher's day (its own times), the pieces it gives a
 * stand-in, the stretches of those outside the shift (`extra`), and who could take it.
 */
export interface StandInShift extends Stretch {
    extra: Stretch[];
    pieces: StandInPiece[];
    options: StandInOption[];
}

/** R38 (D163): one person in an absent teacher's place; its last five worked out when first read. */
export interface StandInAnswer {
    allDay: boolean;
    covers: Cover[];
    pieces: StandInPiece[];
    blockIds: Id[];
    /** R38: everyone who could stand in. */
    options: StandInOption[];
    /** R40: two usual shifts or more, each with who could take it; none for one shift or a substitute. */
    shifts: StandInShift[];
    /** R40: nobody can take the whole day, so one person is put in for each shift. */
    byShift: boolean;
}

/** R47: one thing a time-off request runs into; `refuses` says whether the teacher form turns it away. */
export interface RequestCheck {
    check: 'closed' | 'noNewTimeOff' | 'notice' | 'roomOut';
    refuses: boolean;
    /** noNewTimeOff: its open days that are no-new-time-off days. */
    dates?: DateText[];
    /** notice: the whole hours' notice it gave. */
    hours?: number;
    /** roomOut: the rooms another teacher is out of then. */
    roomIds?: Id[];
}

export interface UsualDay {
    hours: Hours | null;
    scheduled: Id[];
}

/** R60 (D199): one person's hours on a day, in minutes (dayHours). */
export interface DayHours {
    teacherId: Id;
    worked: number;
    break: number;
    /** The worked minutes of their usual day each absence took away (its reason is the screens', D25). */
    timeOut: { absenceId: Id; minutes: number }[];
    usual: number;
    beyond: number;
    /** Someone with no usual week: every minute worked, in place of beyond. */
    asNeeded: number;
    /** A scheduled duty took all or part of their break: a cover (R10) or a meeting (R44). */
    breakLost: boolean;
    /** The break minutes taken. */
    breakLostMinutes: number;
    /** What took them, in this order. */
    breakLostTo: ('cover' | 'meeting')[];
    /** R61: the minutes planned as worked at a time they can't be here, in none of the others; only when there are any. */
    plannedNotHere?: number;
}

export interface UsualRoomBlock extends Stretch {
    teacherId: Id;
    roomId: Id;
}

/** R34, R30. */
export type DayStatus = 'open' | 'closed' | 'programsOnly';

/**
 * R41 (D187): one person's facts for a gap in the pop-up. `fact.kind`: free (on shift in no place),
 * notScheduled, spare (in `roomId`, which keeps its need without them; `spare` how many it has to spare,
 * `nap` when all of that is during its nap), short (in `roomId`, which would be `short` under), break,
 * meeting (R44), absent, notHere (can't be here then, R61), here (already counted in this place), doubleBooked, inRoom (in `roomId`, whose need can't be judged).
 */
export interface CouldGoIn {
    teacherId: Id;
    name: string;
    role?: Role | string;
    group: 'subs' | 'teachers' | 'admins';
    can: boolean;
    whole: boolean;
    gives: Stretch[];
    fact: { kind: 'free' | 'notScheduled' | 'spare' | 'short' | 'onlyLead' | 'break' | 'meeting' | 'absent' | 'notHere' | 'here' | 'doubleBooked' | 'inRoom'; roomId?: Id; spare?: number; nap?: boolean; short?: number };
}

/** R41: the list a center can turn on, one group at a time. */
export interface CouldGoInGroup {
    key: 'subs' | 'teachers' | 'admins';
    options: CouldGoIn[];
}

export interface Grouped<T> {
    key: string;
    options: (T & { partial: boolean })[];
}

/** What stands for a data set held in the rules (kvellEngine's `hold`): only the engine that gave it reads it. */
export type HeldToken = Readonly<object>;

/**
 * The rules built as WebAssembly, as kvellEngine starts them. `ask` answers whatever the question named
 * answers, in the case files' values: the doorway says, call by call, what that is.
 */
export interface Engine {
    hold(data: Records): HeldToken;
    release(token: HeldToken): void;
    heldCount(): number;
    // any: each question answers its own shape; the doorway (kvellRules) says, call by call, which.
    ask(question: string, ...args: unknown[]): any;
}
