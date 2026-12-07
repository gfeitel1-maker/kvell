/**
 * Kvell as the connector holds it: the center's records, read and changed exactly as Kvell in
 * Salesforce does (kvellSalesforceApp), with the screens' own JavaScript. A read takes Salesforce's
 * time first, then the records (HIST-3). A change goes to Kvell's one door in the screens' own shape
 * (describeChange, toDoorSteps), the records are read again, and the teachers it moved get their
 * messages drafted (draftsFor) and saved through the door, so an action here leaves exactly what the
 * same action on a screen leaves (API-8). Nothing is sent by drafting (D30).
 */
import { toCenterData, describeChange, toDoorSteps } from 'c/kvellRecords';
import { draftsFor } from 'c/kvellMessages';
import { word } from 'c/kvellWords';
import { addDays, todayIn } from 'c/coverageRules';

const BEFORE = 7; // as kvellSalesforceApp: a week before the date, or from the first of its month
const AFTER = 31; // and 31 days after it

let groups = 0;

/** The dates read around `date`, as the screens read them. */
export function windowAround(date) {
    const weekBack = addDays(date, -BEFORE);
    const monthStart = `${date.slice(0, 7)}-01`;
    return { from: monthStart < weekBack ? monthStart : weekBack, to: addDays(date, AFTER) };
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
    }

    /** Today at the center, on its own clock. */
    today() {
        try {
            return todayIn(this.data?.center?.timeZone, this.now());
        } catch {
            return todayIn(undefined, this.now());
        }
    }

    /** The center's records around `date` (today when not given), read fresh. */
    async load(date) {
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
     * One change in the screens' shape, as kvellSalesforceApp.save sends it. Returns
     * { asked } when Kvell asks first (nothing was done), otherwise { ok, kind, message, said,
     * drafted, draftProblem }. `confirm` is the person's yes, the code Kvell gave.
     */
    async save(change, { confirm } = {}) {
        const before = this.data;
        const described = describeChange(change, before);
        const body = {
            action: 'change',
            change: { ...described, group: `g${this.now()}-${++groups}`, seen: this.seen, words: before?.words ?? {}, steps: toDoorSteps(change, before) }
        };
        if (confirm) body.confirm = confirm;
        const answer = (await this.api.post('act', body)) ?? {};
        if (answer.kind === 'ask') return { asked: answer };
        // Refused or not, the records are read again, as on the screens, so what is said is what Salesforce holds.
        await this.load(change.cover?.date ?? addDays(before.range.to, -AFTER));
        const { drafted, problem } = await this.draftMessages(before, change);
        return { ok: answer.ok === true, kind: answer.kind, message: answer.message, said: answer.said ?? null, code: answer.code ?? null, drafted, draftProblem: problem };
    }

    /**
     * R18, MSG-1, as kvellSalesforceApp.draftMessages: the teachers the change moved get a draft or
     * their unsent one changes, saved through the door as one change of its own, then read again.
     */
    async draftMessages(before, change) {
        const drafts = draftsFor({ before, after: this.data, change, today: this.today() });
        if (!drafts.length) return { drafted: [], problem: '' };
        const words = this.data?.words;
        const asChange = { type: 'saveRecords', changes: drafts.map((d) => ({ type: 'saveRecord', kind: d.kind, record: d.record })) };
        let problem = '';
        const answer = (await this.api.post('act', {
            action: 'change',
            change: { ...describeChange(asChange, this.data), group: `g${this.now()}-${++groups}`, seen: this.seen, words: words ?? {}, steps: toDoorSteps(asChange, this.data) }
        })) ?? {};
        if (!answer.ok) problem = `The change is saved, but a ${word('message', words)} to a ${word('teacher', words)} couldn't be drafted: ${String(answer.message ?? '').trim().replace(/[.!]*$/, '.')}`;
        await this.load(addDays(this.data.range.to, -AFTER));
        return { drafted: answer.ok ? drafts : [], problem };
    }

    /** Messages sent by the screens' own Apex, once the person's yes (Kvell's code) comes back. */
    async send(ids, { confirm } = {}) {
        const body = { action: 'send', ids };
        if (confirm) body.confirm = confirm;
        const answer = (await this.api.post('act', body)) ?? {};
        if (answer.kind === 'ask') return { asked: answer };
        if (answer.ok) await this.load(addDays(this.data.range.to, -AFTER));
        return answer;
    }

    /** One day's history, newest first, as the History screen reads it. */
    async history(day) {
        const answer = await this.api.get('history', { day });
        if (!answer?.ok) throw new KvellAnswer(answer);
        return answer;
    }
}
