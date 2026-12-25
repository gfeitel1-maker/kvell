/**
 * Kvell as the connector holds it: the center's records, read and changed exactly as Kvell in
 * Salesforce does, with the screens' own JavaScript. A read gives Salesforce's time with the records,
 * read first (HIST-3). A change goes through the screens' own save sequence (kvellSave): described
 * and turned into door steps as a screen does, sent to Kvell's one door, the records read again, and
 * the teachers it moved get their messages drafted and saved through the door, so an action here
 * leaves exactly what the same action on a screen leaves (API-8). Tool calls run one at a time
 * (exclusive, which only callTool uses), and reads and changes outside them in the order asked
 * for; a change is worked out, sent, read again and drafted against the records it was worked out
 * from (their dates and when they were read), so two tool calls at once never draft against each
 * other's records. Nothing is
 * sent by drafting (D30). The session is the save sequence's REST adapter, and keeps Kvell's
 * ask-first: a change or a send Kvell asks about first comes back as { asked }.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { toCenterData } from 'c/kvellRecords';
import { addDays, todayIn } from 'c/kvellDateTime';
import { takenFrom } from 'c/kvellRules';
import { windowAround, centeredOn, saveSequence } from 'c/kvellSave';
import type { Answer, Api } from './salesforce.ts';
import type { Records } from 'kvell/types';

/** The records a session holds: one location's, read around a date, with the range they cover and the center they always have (toCenterData). */
export type Held = Records & { center: NonNullable<Records['center']>; range: NonNullable<Records['range']> };

/** What working out when jobs here take their people needs (DATA-76): whose, from which day, the mark it was asked by, which goes back with it, and every one-day record of theirs from it on. */
interface Redo {
    jobs: { teacherId: string; from: string; mark?: number }[];
    covers: unknown[];
    dayChanges: unknown[];
}

/** What the save sequence answers once a change was tried (kvellSave's answers, read for what the connector says of them). */
interface Tried {
    ok?: boolean;
    kind?: string;
    message?: string;
    said?: unknown;
    code?: string | null;
    drafted?: { record: { id?: string; teacherId?: string; status?: string } }[];
    draftProblem?: string;
    answer?: Answer;
    asked?: Answer;
}

/** The yes a person gave to Kvell's question, the code Kvell gave. */
export interface Confirming {
    confirm?: string;
}

export { windowAround };

/** The date a window of records is read around, or undefined when none is held. */
function windowOf(data: Records | null | undefined) {
    return data?.range ? centeredOn(data.range) : undefined;
}

/** Kvell said no (refused, changed since, or a problem with a support code): its words, as they came. */
export class KvellAnswer extends Error {
    declare answer: Answer;
    constructor(answer?: Answer | null) {
        super(answer?.message ?? 'Kvell didn\'t answer in words it could read. Nothing was done.');
        this.answer = answer ?? {};
    }
}

export class KvellSession {
    declare api: Api;
    declare now: () => number;
    declare data: Held | null;
    declare seen: string | null;
    declare redo: Redo | null;
    declare me: string | null;
    declare named: string | null;
    declare here: string | null;
    declare turns: Promise<unknown>;
    declare turn: AsyncLocalStorage<KvellSession>;
    declare saver: ReturnType<typeof saveSequence>;
    constructor(api: Api, { now = () => Date.now() }: { now?: () => number } = {}) {
        this.api = api;
        this.now = now;
        this.data = null;
        this.seen = null;
        this.redo = null; // from the newest read, until it is sent
        this.me = null;
        this.named = null; // the location the tool call under way names, or null (API-26)
        this.here = null; // its id, once read
        this.turns = Promise.resolve(); // reads, changes and tool calls, one at a time, in the order asked for
        this.turn = new AsyncLocalStorage(); // set inside the tool call holding the session (exclusive)
        this.saver = saveSequence(
            {
                apply: (change, { confirm }: Confirming = {}) => this.post({ action: 'change', change }, confirm),
                send: (ids, label, { confirm }: Confirming = {}) => this.post({ action: 'send', ids }, confirm),
                reload: (date, again, around) => this.read(date ?? windowOf(around ?? this.data)),
                held: () => ({ data: this.data, seen: this.seen }),
                since: (seen) => this.since(seen),
                today: () => this.today(),
                redo: () => this.redoTaken()
            },
            { now }
        );
    }

    async post(body: Record<string, unknown>, confirm?: string): Promise<Answer> {
        const at = this.named ? { ...body, location: this.here ?? this.named } : body;
        return (await this.api.post('act', confirm ? { ...at, confirm } : at)) ?? {};
    }

    /**
     * API-26: the location a tool call is for, by name; none named is Kvell's to allow (one location)
     * or refuse (several). Another than the last: nothing read there stands any more.
     */
    at(location: unknown) {
        const named = String(location ?? '').trim() || null;
        if (named === this.named) return;
        this.named = named;
        this.here = null;
        this.data = null;
        this.seen = null;
        this.redo = null;
    }

    get atNamed() {
        return this.named ? { location: this.named } : {};
    }

    /** Today at the center, on its own clock. */
    today() {
        try {
            return todayIn(this.data?.center?.timeZone, this.now());
        } catch {
            return todayIn(undefined, this.now());
        }
    }

    /** Runs `work` once the reads and changes asked for before it are done. */
    inTurn<T>(work: () => Promise<T>): Promise<T> {
        const turn = this.turns.then(work);
        this.turns = turn.then(
            () => undefined,
            () => undefined
        );
        return turn;
    }

    /**
     * In its turn, unless the tool call holding the session asks: its own reads and changes are
     * already in turn. Anyone else, even while a tool call holds it, waits.
     */
    whenFree<T>(work: () => Promise<T>): Promise<T> {
        return this.turn.getStore() === this ? work() : this.inTurn(work);
    }

    /**
     * API-25: one tool call with the session to itself, from its first read to its last change, so
     * another tool call's read never lands between them.
     */
    exclusive<T>(work: () => Promise<T>): Promise<T> {
        return this.inTurn(() => this.turn.run(this, work));
    }

    /** The center's records around `date` (today when not given), read fresh once the reads and changes before are done. */
    load(date?: string): Promise<Held> {
        return this.whenFree(() => this.read(date));
    }

    async read(date?: string): Promise<Held> {
        const at = date ?? (this.data ? this.today() : todayIn(undefined, this.now()));
        const { from, to } = windowAround(at);
        const answer = await this.api.get('center', { from, to, ...this.atNamed });
        if (!answer?.ok) throw new KvellAnswer(answer);
        // Casts: Kvell's own answer is the lists as Salesforce names them, and what toCenterData gives is read as Records, as kvellSalesforceApp reads it (it always has its center).
        this.data = { ...(toCenterData((answer.records ?? {}) as Parameters<typeof toCenterData>[0]) as Records & { center: NonNullable<Records['center']> }), range: { from, to }, ...(answer['notHere'] ? { notHere: answer['notHere'] as Records['notHere'] } : {}) };
        this.redo = (answer['redo'] as Redo | undefined) ?? null;
        this.seen = answer.now ?? null;
        this.me = answer.me ?? null;
        this.here = answer.location ?? null;
        return this.data;
    }

    /**
     * API-502: when each person marked here is taken, worked out from the records just read and sent for the door to keep for their
     * other jobs, as the screens do after a save. What isn't kept stays marked, for the next to open the location in Kvell. The door
     * keeps what it is sent whole or not at all, so what it refuses is sent again person by person: one never holds up the rest.
     */
    async redoTaken() {
        const { redo, data, seen } = this;
        this.redo = null;
        if (!redo || !data) return;
        const { covers, dayChanges } = toCenterData({ covers: redo.covers, dayChanges: redo.dayChanges } as Parameters<typeof toCenterData>[0]) as Records;
        const taken = redo.jobs.flatMap(({ teacherId, from, mark }) => {
            try {
                return takenFrom({ ...data, covers, dayChanges }, [teacherId], from).map((one) => ({ ...one, mark }));
            } catch {
                return []; // still marked
            }
        });
        if (!taken.length) return;
        const { ok } = await this.post({ action: 'taken', taken, seen });
        if (!ok && taken.length > 1) for (const one of taken) await this.post({ action: 'taken', taken: [one], seen });
    }

    /**
     * A change handed to the save sequence in its turn, worked out from the records held when it was
     * asked for (what its tool just read) and carrying when they were read (D93).
     */
    queued(change: Parameters<ReturnType<typeof saveSequence>['save']>[0], options: Confirming) {
        const data = this.data;
        const seen = this.seen;
        return this.whenFree(() => this.saver.save(change, { ...options, data, seen }));
    }

    /**
     * One change in the screens' shape, as a screen sends it. Returns { asked } when Kvell asks first
     * (nothing was done), otherwise { ok, kind, message, said, code, drafted, draftProblem }.
     * `confirm` is the person's yes, the code Kvell gave. The change carries when the records it was
     * worked out from were read, even when another change goes first, so the door refuses it over a
     * change made since (D93), and is read again around those records' dates.
     */
    async save(change: Parameters<ReturnType<typeof saveSequence>['save']>[0], { confirm }: Confirming = {}) {
        const result = (await this.queued(change, { confirm })) as Tried | null; // a cast: kvellSave's answers are several shapes, read here by name
        if (!result || result.asked) return result ?? {};
        const { ok, kind, message, said, code, drafted, draftProblem } = result;
        return { ok, kind, message, said, code, drafted, draftProblem };
    }

    /** Messages sent by the screens' own Apex, once the person's yes (Kvell's code) comes back. */
    async send(ids: string[], { confirm }: Confirming = {}) {
        const result = (await this.queued({ type: 'sendMessages', ids }, { confirm })) as Tried; // a cast: a known change type always answers
        if (result.asked) return result;
        return result.answer;
    }

    /**
     * The history entries saved since `seen` (each with its id), read from the history of the days
     * from then to now on the center's clock; null when that can't be told for sure (more than a
     * day apart, a history too long to show whole, or a read that failed), or when someone here can't
     * be was changed at their other job (DATA-79).
     */
    async since(seen: string) {
        const from = Math.floor(Date.parse(seen) / 1000) * 1000;
        if (Number.isNaN(from)) return null;
        const dayOf = (ms: number) => {
            try {
                return todayIn(this.data?.center?.timeZone, ms);
            } catch {
                return todayIn(undefined, ms);
            }
        };
        const first = dayOf(from);
        const last = dayOf(Math.max(this.now(), from));
        if (last > addDays(first, 1)) return null;
        const entries = [];
        for (const day of first === last ? [first] : [first, last]) {
            const answer = await this.api.get('history', { day, since: seen, ...this.atNamed });
            if (!answer?.ok || answer.more || answer['told']) return null;
            const at = (e: { at?: unknown }) => Date.parse(String(e.at ?? '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
            // An entry whose time can't be read is kept, so it counts as not this session's own.
            entries.push(...(answer.entries ?? []).filter((e) => !(at(e) < from)));
        }
        return entries;
    }

    /** One day's history, newest first, as Setup's History reads it. */
    async history(day: string) {
        const answer = await this.api.get('history', { day, ...this.atNamed });
        if (!answer?.ok) throw new KvellAnswer(answer);
        return answer;
    }
}
