/**
 * The one door's shapes, for the TypeScript checker only (`npm run types`, tsconfig.json): what the door
 * (core/door/memoryDoor.js, core/door/rustDoor.ts) answers, what core/door/host.ts and core/door/kept.ts
 * ask of it, and the SQLite a part gives core/door/kept.ts. Written from docs/engineering/door-contract.md,
 * docs/data.md and the door's own answers; the records are Salesforce-shaped (`Id`, `Name`, `Center__c`, …)
 * and core/door/fields.json lists every field a change may write.
 */

/** A record as Salesforce holds it, and as the door keeps it: an `Id`, and fields by Salesforce's names. */
export interface Row {
    Id: string;
    [field: string]: unknown;
}

/** A location (Kvell_Center__c): only the fields the connecting code reads. */
export interface CenterRow extends Row {
    Time_Zone__c?: string | null;
    Form_Off__c?: boolean;
}

/** A teacher (Kvell_Teacher__c): only the fields the connecting code reads. */
export interface TeacherRow extends Row {
    Erased__c?: unknown;
    Employee_Number__c?: unknown;
}

/** A message (Kvell_Message__c): only the fields the connecting code reads. */
export interface MessageRow extends Row {
    Channel__c?: string;
    Status__c?: string;
}

/** Every list the door keeps, by the rules' names for them (`centers`, `messages`, …). */
export interface Lists {
    [list: string]: Row[];
    centers: CenterRow[];
    messages: MessageRow[];
    teachers: TeacherRow[];
}

/** The lists a door is opened with, none of which has to be there: the keeper adds what is missing. */
export type GivenLists = Partial<Lists>;

/** Who a call is from (CLOUD-3); `by` is an admin's id. */
export interface As {
    by?: string | null;
}

/** An entry of the door's history (HIST-*): what one change did, kept so it can be shown and undone. */
export interface HistoryEntry {
    id: string;
    label?: string;
    area?: string;
    action?: string;
    group?: string;
    at: string;
    byId?: string;
    by?: string;
    undoes?: string | null;
    from?: string | null;
    location?: string | null;
    [field: string]: unknown;
}

/** What the door keeps besides `records` and `history` (memoryDoor's `state()`). */
export interface DoorState {
    time: number;
    n: number;
    touched: unknown[];
    chosen: unknown[];
    removed: unknown[];
    idLast: number;
    /** The access records, only in a center moved over (docs/engineering/access-door.md), where whatever it is counts. */
    access?: unknown;
    /** Who has several jobs, a row a job; there only once two teachers were joined (docs/engineering/access-one-person.md), and then whatever it is counts. */
    joined?: unknown;
}

/** What a part saved of a door, to open it again: its state, with its history. */
export interface Saved extends Partial<DoorState> {
    history?: HistoryEntry[];
}

/** A search of the history the door can answer itself (host.ts `findHistory`). */
export interface HistoryQuery {
    location: string | null;
    from: number;
    to: number | null;
    areas: string[] | null;
    most: number;
}

export interface HistoryFound {
    entries: HistoryEntry[];
    more: boolean;
    undone: string[];
}

/** The answer to KvellController.loadCenter (the part of it the connecting code reads). */
export interface Loaded {
    now: string;
    me: string | null;
    location: string | null;
    records: Lists;
    [field: string]: unknown;
}

/** MSG-12: how a part sends one message (an email is not sent from every part). */
export interface Delivery {
    status: string;
    result: string;
}
export type Deliver = (message: MessageRow, teacher?: Row) => Delivery | null | undefined;

/** Who opens a part, each once, and which way: in charge of it, by a position above it, or let in by hand. */
export interface PartOpeners { part: string; people: { id: string; how: 'inCharge' | 'above' | 'letIn' }[] }

/** Someone Kvell knows by the email they sign in with. */
export interface Known { id: string; email: string; name: string }

/** What a door can't know of a move: who holds the old permission and has never signed in, and who opened Kvell since it was opened. */
export interface MoveFrom { old?: Known[]; came?: string[] }

/** A move worked out as things are now: what `move` was given and what it answered, and the text its mark is a digest of. */
export interface MoveLook {
    facts: { Locations: unknown[]; People: { Id: string; Email: string | null }[]; Shares: unknown[]; [field: string]: unknown };
    answer: import('../door/moveAccess.ts').Moved;
    day: string;
    at: string;
    text: string;
}

/** What is kept of a move once it is made, as ids: the comparison said yes to, who was brought over, the first super admins, and how many entries it began the access record with. */
export interface MovedOver { day: string; opens: unknown[]; users: string[]; supers: string[]; entries: number }

/** The page of a center's move and a change on it, as this admin may have them (core/door/moveDesk.ts). */
export interface MoveCalls {
    shows(): boolean;
    page(): Promise<{ ok: boolean; message?: string; [field: string]: unknown }>;
    change(change: unknown): Promise<MoveAnswer>;
}
export type MoveAnswer = { ok: true } | { ok: false; kind: 'refused' | 'changed' | 'problem'; why: string; message: string };

/** The door, as memoryDoor and the keeper in Rust both answer it. */
export interface Door {
    readonly records: Lists;
    readonly history: HistoryEntry[];
    readonly broken?: boolean;
    now(): string;
    state(): DoorState;
    wait(ms: number): void;
    load(from: string, to: string, location: string | null, firstDay: string | null, as?: As): Loaded;
    apply(change: unknown, as?: As): unknown;
    send(ids: string[], label: unknown, options?: As & { deliver?: Deliver }): { ok: boolean; message?: string; [field: string]: unknown };
    whoCanOpen(location: unknown, as?: As): unknown;
    /** Who has access, and a change to it (docs/engineering/access-door.md); `openers` for anyone but a super admin. */
    accessPage(as?: As): { ok: boolean; message?: string; openers?: PartOpeners[]; [field: string]: unknown };
    changeAccess(change: unknown, as?: As): unknown;
    /** Two teachers joined as one person, or one job taken apart, in one save; and a person's jobs, for whoever opens them all (docs/engineering/access-one-person.md). */
    changePerson(change: unknown, as?: As): unknown;
    jobsOf(job: unknown, as?: As): { ok: true; now: string; jobs: { id: string; location: string; by: string | null; at: string; number: string }[] };
    /** The way back in (docs/engineering/access-move.md), for cloudflare/wayBack.ts alone, which settles that it may be: someone named a super admin from the account, and a try that came to nothing. */
    nameSuperAdmin(user: string): { ok: true } | { ok: false; why: string };
    triedToName(): { ok: true } | { ok: false; why: string };
    /** A center's move to People and access (docs/engineering/access-move.md), for core/door/moveDesk.ts alone, which asks who may. */
    moveLook(answers: unknown, as?: As & MoveFrom): MoveLook;
    moveOver(answers: unknown, as?: As & MoveFrom & { text?: string }): { ok: true } & MovedOver | { ok: false; why: 'moved' | 'shown' | 'unanswered' | 'unexplained' | 'notKept' };
    moveCheck(kept: MovedOver, as?: As): { zone: unknown; [field: string]: unknown };
    /** For a super admin alone: whether one person, whichever department they are in, has this whole name, to erase them. */
    findToErase(name: unknown, number?: unknown, as?: As): { ok: boolean; message?: string; [field: string]: unknown };
    file: {
        look(location: string | null, since: string | null, as?: As): Promise<{ now: string; [field: string]: unknown }>;
        part(location: unknown, list: unknown, after: unknown, as?: As): Promise<unknown>;
        soFar(group: unknown, as?: As): Promise<unknown>;
    };
    /** Only the keeper in Rust finds a history itself (CLOUD-7). */
    historyFind?(query: HistoryQuery): HistoryFound;
    historySince?(from: number): HistoryEntry[];
    rewrittenEntries?(): HistoryEntry[];
    keptRewritten?(): void;
    /** The teacher's time-off form (CLOUD-550): only the keeper in Rust takes it. */
    form?(request: unknown): { answer: unknown; saved: boolean };
}

/** A row SQLite gives back: each column's value, which is text, a whole number or nothing, for the code to check or cast where it counts on it. */
export interface SqlRow {
    list?: unknown;
    id?: unknown;
    data?: unknown;
    seq?: unknown;
    value?: unknown;
    n?: unknown;
    [column: string]: unknown;
}

/** The SQLite a part gives core/door/kept.ts: a file on one computer, a Durable Object's storage on Cloudflare. */
export interface Sql {
    all(query: string, ...values: unknown[]): SqlRow[];
    run(query: string, ...values: unknown[]): void;
    /** Runs `fn` all or nothing; throws when it can't. */
    transaction(fn: () => void): void;
    /** Takes the old bytes out of the file itself, where the place can (DESK-8). */
    compact?(): void;
}

/** What a problem Kvell can't explain is kept as, for support (HIST-10). */
export interface Problem {
    code: string;
    at: string;
    by: string | null;
    doing: string;
    detail: string;
}

/** An error as Apex throws a refusal: the words a screen shows are in `body.message`. */
export interface Refusal extends Error {
    body: { message: string };
}

/** The ways a part keeps the teacher form's link (FORM-26, FORM-27). */
export interface FormLinks {
    read(locationId: string): string | null;
    replace(locationId: string): string | null;
    note?: string | null;
}
