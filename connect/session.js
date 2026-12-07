/**
 * Kvell as the connector holds it: the center's records, read and changed exactly as Kvell in
 * Salesforce does, with the screens' own JavaScript. A read gives Salesforce's time with the records,
 * read first (HIST-3). A change goes through the screens' own save sequence (kvellSave): described
 * and turned into door steps as a screen does, sent to Kvell's one door, the records read again, and
 * the teachers it moved get their messages drafted and saved through the door, so an action here
 * leaves exactly what the same action on a screen leaves (API-8). Tool calls run one at a time
 * (exclusive), and reads and changes outside them in the order asked for; a change is worked out,
 * sent, read again and drafted against the records it was worked out from (their dates and when
 * they were read), so two tool calls at once never draft against each other's records. Nothing is
 * sent by drafting (D30). The session is the save sequence's REST adapter, and keeps Kvell's
 * ask-first: a change or a send Kvell asks about first comes back as { asked }.
 */
import { toCenterData } from 'c/kvellRecords';
import { todayIn } from 'c/coverageRules';
import { windowAround, centeredOn, saveSequence } from 'c/kvellSave';

export { windowAround };

/** The date a window of records is read around, or undefined when none is held. */
function windowOf(data) {
    return data?.range ? centeredOn(data.range) : undefined;
}

/** Kvell said no (refused, changed since, or a problem with a support code): its words, as they came. */
export class KvellAnswer extends Error {
    constructor(answer) {
        super(answer?.message ?? 'Kvell didn\'t answer in words it could read. Nothing was done.');
        this.answer = answer ?? {};
    }
}

export class KvellSession {
    constructor(api, { now = () => Date.now() } = {}) {
        this.api = api;
        this.now = now;
        this.data = null;
        this.seen = null;
        this.me = null;
        this.turns = Promise.resolve(); // reads, changes and tool calls, one at a time, in the order asked for
        this.inside = false; // a tool call has the session: its own reads and changes run at once
        this.saver = saveSequence(
            {
                apply: (change, { confirm } = {}) => this.post({ action: 'change', change }, confirm),
                send: (ids, label, { confirm } = {}) => this.post({ action: 'send', ids }, confirm),
                reload: (date, again, around) => this.read(date ?? windowOf(around ?? this.data)),
                held: () => ({ data: this.data, seen: this.seen }),
                today: () => this.today()
            },
            { now }
        );
    }

    async post(body, confirm) {
        return (await this.api.post('act', confirm ? { ...body, confirm } : body)) ?? {};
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
    inTurn(work) {
        const turn = this.turns.then(work);
        this.turns = turn.then(
            () => undefined,
            () => undefined
        );
        return turn;
    }

    /** In its turn, unless a tool call holding the session asks (its reads and changes are already in turn). */
    whenFree(work) {
        return this.inside ? work() : this.inTurn(work);
    }

    /**
     * API-25: one tool call with the session to itself, from its first read to its last change, so
     * another tool call's read never lands between them.
     */
    exclusive(work) {
        return this.inTurn(async () => {
            this.inside = true;
            try {
                return await work();
            } finally {
                this.inside = false;
            }
        });
    }

    /** The center's records around `date` (today when not given), read fresh once the reads and changes before are done. */
    load(date) {
        return this.whenFree(() => this.read(date));
    }

    async read(date) {
        const at = date ?? (this.data ? this.today() : todayIn(undefined, this.now()));
        const { from, to } = windowAround(at);
        const answer = await this.api.get('center', { from, to });
        if (!answer?.ok) throw new KvellAnswer(answer);
        this.data = { ...toCenterData(answer.records ?? {}), range: { from, to } };
        this.seen = answer.now ?? null;
        this.me = answer.me ?? null;
        return this.data;
    }

    /**
     * A change handed to the save sequence in its turn, worked out from the records held when it was
     * asked for (what its tool just read) and carrying when they were read (D93).
     */
    queued(change, options) {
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
    async save(change, { confirm } = {}) {
        const result = await this.queued(change, { confirm });
        if (!result || result.asked) return result ?? {};
        const { ok, kind, message, said, code, drafted, draftProblem } = result;
        return { ok, kind, message, said, code, drafted, draftProblem };
    }

    /** Messages sent by the screens' own Apex, once the person's yes (Kvell's code) comes back. */
    async send(ids, { confirm } = {}) {
        const result = await this.queued({ type: 'sendMessages', ids }, { confirm });
        if (result.asked) return result;
        return result.answer;
    }

    /** One day's history, newest first, as the History screen reads it. */
    async history(day) {
        const answer = await this.api.get('history', { day });
        if (!answer?.ok) throw new KvellAnswer(answer);
        return answer;
    }
}
