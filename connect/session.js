/**
 * Kvell as the connector holds it: the center's records, read and changed exactly as Kvell in
 * Salesforce does, with the screens' own JavaScript. A read gives Salesforce's time with the records,
 * read first (HIST-3). A change goes through the screens' own save sequence (kvellSave): described
 * and turned into door steps as a screen does, sent to Kvell's one door, the records read again, and
 * the teachers it moved get their messages drafted and saved through the door, so an action here
 * leaves exactly what the same action on a screen leaves (API-8). Changes go one at a time, and a
 * read waits for the changes under way, so two tool calls at once never draft against each other's
 * records. Nothing is sent by drafting (D30). The session is the save sequence's REST adapter, and
 * keeps Kvell's ask-first: a change or a send Kvell asks about first comes back as { asked }.
 */
import { toCenterData } from 'c/kvellRecords';
import { todayIn } from 'c/coverageRules';
import { windowAround, centeredOn, saveSequence } from 'c/kvellSave';

export { windowAround };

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
        this.reads = Promise.resolve(); // reads wait for the changes handed in before them
        this.saver = saveSequence(
            {
                apply: (change, { confirm } = {}) => this.post({ action: 'change', change }, confirm),
                send: (ids, label, { confirm } = {}) => this.post({ action: 'send', ids }, confirm),
                reload: (date) => this.read(date ?? (this.data?.range ? centeredOn(this.data.range) : undefined)),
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

    /** The center's records around `date` (today when not given), read fresh once the changes before are done. */
    load(date) {
        const turn = this.reads.then(() => this.read(date));
        this.reads = turn.then(
            () => undefined,
            () => undefined
        );
        return turn;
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

    /** A change handed to the save sequence; reads asked for after it wait for it. */
    queued(change, options) {
        const turn = this.saver.save(change, options);
        this.reads = Promise.all([this.reads, turn.catch(() => undefined)]).then(() => undefined);
        return turn;
    }

    /**
     * One change in the screens' shape, as a screen sends it. Returns { asked } when Kvell asks first
     * (nothing was done), otherwise { ok, kind, message, said, code, drafted, draftProblem }.
     * `confirm` is the person's yes, the code Kvell gave. The change carries when the records it was
     * worked out from were read, even when another change goes first, so the door refuses it over a
     * change made since (D93).
     */
    async save(change, { confirm } = {}) {
        const result = await this.queued(change, { confirm, seen: this.seen });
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
