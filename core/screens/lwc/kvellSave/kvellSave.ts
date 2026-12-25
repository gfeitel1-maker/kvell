/**
 * Kvell's one save sequence, whoever saves: the screens in Salesforce (kvellSalesforceApp), the
 * connector (salesforce/connect/session.ts) and the preview. A change is described in the screens' words
 * (describeChange) and turned into door steps (toDoorSteps), sent to Kvell's door, the records are
 * read again whatever the door answered (tried once more when that read fails), the teachers the
 * change moved get their messages drafted (draftsFor) and saved through the door as a change of their
 * own, and the records are read again (HIST-1, HIST-3, R18, MSG-1). Changes go one at a time, each
 * with its reloads, so a reload never lands in the middle of another change and messages are never
 * drafted against another change's records. Undo takes back this sequence's own changes, newest
 * first (R15). Nothing is sent by drafting (D30).
 *
 * Plain TypeScript with no Salesforce import, so the connector runs it in Node (salesforce/connect/hooks.mjs).
 * Where a change goes is the adapter, `door`, which the caller hands in:
 *
 *   apply(change, options) -> answer      one change through the door: { ok: true, entryId, said?,
 *                                         touched? } or { ok: false, kind, message, code? }; kind 'ask'
 *                                         means Kvell asks first and nothing was done (API).
 *   send(ids, label, options) -> answer   messages sent (MSG-12): { ok, ... } as the door sends them.
 *   reload(date, again, around) -> data   the records read again around `date`, or when not given around
 *                                         the window of `around` (the records the change was worked out
 *                                         from), Salesforce's time first; `again` is the one retry after a
 *                                         read that failed. Throws when it can't read.
 *   held() -> { data, seen }              the records held now and when they were read.
 *   since(seen) -> entries | null         (optional) the history entries saved since `seen`, each with
 *                                         its `id`, or null when that can't be told for sure.
 *   today() -> 'YYYY-MM-DD'               today at the center.
 *   redo() -> anything                    (optional) after the reload: when the people marked by the change are
 *                                         taken, worked out again and kept for their other jobs (DATA-76).
 *
 * `options` (a person's yes, for the connector) are handed to apply and send unchanged.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
import { toDoorSteps, undoneAsChange } from 'c/kvellRecords';
import { describeChange, importedFrom } from 'c/kvellChangeWords';
import { draftsFor } from 'c/kvellMessages';
import { aWord, word } from 'c/kvellWords';
import { outcomeUnknown } from 'c/kvellSaveTracker';
import { BEFORE, AFTER, windowAround, centeredOn } from 'c/coverageHeld';
import type { Records, Id, DateText } from 'kvell/types';
import type { Touched } from 'c/kvellRecords';

/** the door's answer */
export type Answer = { ok?: boolean, kind?: string, message?: string, said?: unknown, code?: string | null, entryId?: Id | null, touched?: Touched[], unknown?: boolean };
/** a change, in the screens' words */
export type Change = { type?: string, ids?: Id[], written?: boolean, fromFile?: boolean, cover?: { date?: DateText }, standIn?: { date?: DateText }, [field: string]: unknown };
/** where a change goes (see above) */
export interface Door {
    apply: (change: object, options: object) => Promise<Answer | null | undefined>;
    send: (ids: Id[] | undefined, label: string, options: object) => Promise<Answer>;
    reload: (date: DateText | undefined, again: boolean, around: Records | null | undefined) => Promise<Records>;
    held: () => { data: Records | null | undefined, seen: string | null | undefined };
    since?: (seen: string) => Promise<{ id?: Id }[] | null>;
    today: () => DateText;
    redo?: () => Promise<unknown>;
}
export type Undoable = { entryId: Id, label: string, fromFile: boolean };
export type Drafting = { drafts: unknown[], problem: string, entryId: Id | null | undefined };

// Which dates are read around a date is coverageHeld's one definition, handed on here for the save's callers.
export { BEFORE, AFTER, windowAround, centeredOn };
export const NOTHING_TO_UNDO = 'Nothing to undo.';

/** undefined is in the type so `includes(change?.type)` can ask with no change, or one with no type: it is never listed. */
const CHANGES: readonly (string | undefined)[] = ['addCover', 'standIn', 'saveRecord', 'saveRecords', 'removeRecord', 'sendMessages', 'whoOpens', 'undo', 'erase'];

let groups = 0; // each action's own group id, so its history entries read together

/**
 * The save sequence over one door. `now` gives the clock for group ids.
 * Returns { save(change, options), undoable() }:
 *
 * - save(change, options) waits for the changes before it, then runs this one; `options.begin` is
 *   called as its turn starts (not for an Undo with nothing to undo); `options.data` and
 *   `options.seen` (when given) are the records the change was worked out from and when they were
 *   read, used in place of those held when its turn comes (D93). That time moves on to the latest
 *   read only when everything saved in between was this sequence's own (since), so a quick second
 *   change is never refused over the admin's own first one, and always over anyone else's. Resolves to null for a change type it
 *   doesn't know; { asked } when Kvell asks first (nothing done, nothing read); otherwise
 *   { ok, kind, message, said, code, answer, entryIds, drafted, draftProblem }. A door that throws
 *   rejects this save only; the next still runs.
 * - undoable() is what Undo would take back next: { label, entryId } or null.
 */
export function saveSequence(door: Door, { now = () => Date.now() }: { now?: () => number } = {}) {
    let tail = Promise.resolve();
    const undoStack: Undoable[] = []; // this sequence's own changes, newest last: { entryId, label, fromFile }
    const own: Set<Id | null | undefined> = new Set(); // every history entry this sequence saved
    const group = () => `g${now()}-${++groups}`;

    async function reload(date: DateText | undefined, around: Records | null | undefined) {
        try {
            return await door.reload(date, false, around);
        } catch {
            return door.reload(date, true, around);
        }
    }

    /**
     * D93: when a change's records were read. A change worked out before this sequence's own last
     * re-read is sent with that re-read's time only when every change saved since it was read was
     * this sequence's own; otherwise (anyone else's, or it can't be told) with its own read time, so
     * the door refuses it over the other change.
     */
    async function seenFor(captured: string | null | undefined, held: { seen: string | null | undefined }) {
        if (captured === undefined) return held.seen;
        if (!captured || !held.seen || captured >= held.seen || !door.since) return captured;
        try {
            const entries = await door.since(captured);
            if (Array.isArray(entries) && entries.every((e) => own.has(e?.id))) return held.seen;
        } catch {
            // Can't be told: kept strict.
        }
        return captured;
    }

    /**
     * @param change every caller sends one; the ?. below stays as a guard
     */
    async function run(change: Change, { begin, seen, data, ...options }: { begin?: () => void, seen?: string | null, data?: Records | null, [option: string]: unknown }) {
        if (!CHANGES.includes(change?.type)) return null;
        if (change.type === 'undo' && !undoStack.length) return { ok: false, nothing: true, message: NOTHING_TO_UNDO, said: null, entryIds: [], drafted: [], draftProblem: '' };
        begin?.();
        const held = door.held();
        const before = data === undefined ? held.data : data;
        const words = before?.words ?? {};
        let undoing: Undoable | null = null;
        let described: { label: string } | null = null;
        let answer: Answer | null | undefined;
        if (change.type === 'undo') {
            // An Undo with nothing to undo returned above, so the stack has one.
            undoing = undoStack.at(-1) as Undoable;
            answer = await door.apply({ undo: undoing.entryId, words }, options);
        } else if (change.type === 'erase') {
            // HIST-25 (D282, D291): a person's details erased, the door's own change { erase, name, seen } (the adapter
            // adds the location), with the `jobs` a screen showed of someone with several, if it did (DATA-82); never offered to Undo (HIST-28), and nothing to draft, since no one's day moves.
            answer = await door.apply({ erase: change['teacherId'], name: change['name'], seen: await seenFor(seen, held), ...(change['jobs'] ? { jobs: change['jobs'] } : {}), words }, options);
        } else {
            let steps;
            try {
                described = describeChange(change, before);
                if (change.type !== 'sendMessages') steps = toDoorSteps(change, before);
            } catch (e) {
                // A change that can't be put together is said, and nothing goes to the door.
                // A throw can be anything; the cast only lets its message be read, which ?. does safely.
                answer = { ok: false, message: (e as { message?: string } | null | undefined)?.message || 'That change couldn\'t be made. Nothing was saved.' };
            }
            const file = answer ? '' : importedFrom(change); // IMPORT-15
            if (!answer && change.type === 'sendMessages') answer = await door.send(change.ids, (described as { label: string }).label, options); // described unless it threw, which set answer
            else if (!answer) answer = await door.apply({ ...described, ...(file ? { from: file } : {}), group: group(), seen: await seenFor(seen, held), words, steps }, options);
            // Sent messages are never offered to Undo; nor are messages the admin wrote (MSG-49): messages are
            // never deleted (ACCESS-9), so one not wanted is taken back with Don't send.
            // Nor is who may open a location (ACCESS-43): Setup changes it back.
            if (change.type === 'sendMessages' || change.type === 'whoOpens' || change.written) described = null;
        }
        answer = answer ?? {};
        if (answer.kind === 'ask') return { asked: answer };
        const ok = answer.ok === true;
        if (ok && answer.entryId) own.add(answer.entryId);
        if (undoing && (ok || answer.kind === 'changed' || answer.kind === 'refused')) {
            // Done, or never possible now (someone changed it since): the next Undo goes to the one before.
            undoStack.pop();
        } else if (ok && described && answer.entryId) {
            undoStack.push({ entryId: answer.entryId, label: described.label, fromFile: change.fromFile === true });
        }
        // Refused or not, the records are read again, around the dates the change was worked out
        // from, so what is shown is what Salesforce holds. When nothing was saved and they can't be
        // read, the door's own answer (and any support code) is still what is said.
        let after;
        try {
            after = await reload(change.cover?.date ?? change.standIn?.date, before);
        } catch (e) {
            // Saved (or sent) all the same: said as done, with a note that the records couldn't be
            // read again, never as refused (SHOW-134, MSG-42). No messages can be drafted without them.
            // A support code in the failed read's own words is always passed on.
            // A throw can be anything; the cast only lets its message be read, which ?. does safely.
            const code = /For support: [\w-]+/.exec(String((e as { message?: string } | null | undefined)?.message ?? e ?? ''))?.[0];
            const support = code ? ` ${code}.` : '';
            const sentThem = change.type === 'sendMessages';
            const problem = !ok ? '' : sentThem
                ? `The ${word('messages', words)} were sent. Please reload the page to see the latest.${support}`
                : `Your change is saved, but no ${word('messages', words)} were drafted. Please reload the page to see the latest.${support}`;
            return result(answer, ok, { drafts: [], problem, entryId: null });
        }
        // The times of anyone with a job elsewhere, worked out again where this change marked them (DATA-76). They stay
        // marked when it can't be done, and the next to open the location does it: nothing is said, as the change is saved.
        try {
            await door.redo?.();
        } catch {
            // Still marked.
        }
        // D115: days added from a calendar file draft no messages, nor does undoing them; nor does erasing a person (HIST-25).
        if (change.type === 'erase' || (undoing ? undoing.fromFile : change.fromFile === true)) return result(answer, ok, { drafts: [], problem: '', entryId: null });
        const told = undoing ? undoneAsChange(answer.touched, after) : change;
        return result(answer, ok, await draftMessages(before, after, told));
    }

    function result(answer: Answer, ok: boolean, drafting: Drafting) {
        return {
            ok,
            kind: answer.kind,
            message: answer.message,
            said: answer.said ?? null,
            code: answer.code ?? null,
            answer,
            entryIds: [ok ? answer.entryId : null, drafting.entryId].filter(Boolean),
            drafted: drafting.drafts,
            draftProblem: drafting.problem
        };
    }

    /**
     * R18, MSG-1: once a change and its reload are done, the teachers it moved get a draft message,
     * or their unsent one changes, worked out by comparing the records before and after
     * (kvellMessages), so only what really saved is told, even after a refusal. The drafts save
     * through the door as one change of their own (not one Undo takes back: undoing the change
     * redrafts them), and the records are read again so To send shows them.
     */
    async function draftMessages(before: Records | null | undefined, after: Records, change: Change): Promise<Drafting> {
        // MSG-1: what changed at a person's other job is that location's to tell, so it never drafts a message here (DATA-80).
        const ofHere = (data: Records | null | undefined) => data && { ...data, notHere: [] };
        const drafts = draftsFor({ before: ofHere(before), after: ofHere(after) as Records, change, today: door.today() });
        if (!drafts.length) return { drafts: [], problem: '', entryId: null };
        const words = after?.words;
        const asChange = { type: 'saveRecords', changes: drafts.map((d) => ({ type: 'saveRecord', kind: d.kind, record: d.record })) };
        const answer = (await door.apply({ ...describeChange(asChange, after), group: group(), seen: door.held().seen, words: words ?? {}, steps: toDoorSteps(asChange, after) }, {})) ?? {};
        if (answer.ok && answer.entryId) own.add(answer.entryId);
        // Said after a refusal too, so never that the change saved.
        const lead = aWord('message', words).replace(/^./, (c) => c.toUpperCase());
        const problem = answer.ok
            ? ''
            : answer.unknown || outcomeUnknown(answer.message)
                ? `${lead} may not have been drafted. Please check To send.`
                : `${lead} couldn't be drafted: ${String(answer.message ?? '').trim().replace(/[.!]*$/, '.')}`;
        await reload(undefined, after);
        return { drafts: answer.ok ? drafts : [], problem, entryId: answer.ok ? answer.entryId ?? null : null };
    }

    return {
        save(change: Change, options: { begin?: () => void, seen?: string | null, data?: Records | null, [option: string]: unknown } = {}) {
            const turn = tail.then(() => run(change, options));
            tail = turn.then(
                () => undefined,
                () => undefined
            );
            return turn;
        },
        undoable() {
            // The length has just said there is one.
            if (!undoStack.length) return null;
            const { label, entryId } = undoStack.at(-1) as Undoable;
            return { label, entryId };
        }
    };
}
