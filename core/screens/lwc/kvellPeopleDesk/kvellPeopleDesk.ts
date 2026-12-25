import type { Id } from 'kvell/types';
import type { PeoplePage, RecordEntry } from 'c/kvellPeopleWords';
import type { Job } from 'c/kvellPersonDesk';

/** what the screen asks for: the page read, the entries before those shown, a change (sent only when `stillSo` of the page read again just before it, where there is one), what a removal left tried again, someone found by their whole name to erase (`number`, their ID number, where that is asked for), or the erasure, sent as the door takes it; `isThere`, whether the screen that asked is still shown to say what became of it; `own`, for a change to the access of whoever is signed in, what is said once it is done, wherever they are then, and the parts it closes to them */
export type PeopleWork = { do: 'read' } | { do: 'older' } | { do: 'change', token: number, change: Record<string, unknown>, isThere?: () => boolean, own?: { said: string, closed: Id[] }, stillSo?: (page: PeoplePage) => boolean } | { do: 'finish', token: number, user?: Id | null, isThere?: () => boolean } | { do: 'find', name: string, number: string | null } | { do: 'erase', token: number, change: Erasure, isThere?: () => boolean };

/** an erasure in a department that may not open to whoever asks, as the door takes it: `seen` is the `now` they were found at; `jobs`, every job of theirs that was shown, where there were several (DATA-82) */
export type Erasure = { erase: Id, name: string, seen: string, elsewhere: true, jobs?: Id[] };

/** what the door says of a whole name (KvellPeople.findToErase): whether anyone has it, and only of one person who and when that was; `jobs`, theirs, as KvellOnePerson.jobsOf gives them: none but to someone who opens every department of theirs */
export type Found = { found: 'none' | 'one' | 'several' | 'otherNumber', now: string, id?: Id, name?: string, jobs?: Job[] };

/**
 * what the door answered the change sent with `token`, said as it said it: `kind` is 'refused', 'changed' (what was shown isn't so any
 * more) or 'warn' (it waits for a yes to that) when it isn't `ok`, and `why` the door's word for it; `unread`, saved but the page couldn't be read again; `said`, what an erasure did and knows it left
 */
export type PeopleAnswer = { token: number, ok: boolean, kind?: string, why?: string, message?: string, said?: string, alone?: boolean, unread?: boolean };

/** what the screen is given: the page as last read, and how the last asking went; `found`, of the name last looked for, until the one found is erased or has changed */
export type People = { page: PeoplePage | null, reading: boolean, error: string, readingOlder: boolean, olderError: string, finding: boolean, found: Found | null, findError: string, answer: PeopleAnswer | null };

/** the door's calls (KvellPeople), however a part makes them */
export type PeopleCalls = {
    page: () => Promise<unknown>,
    older: (before: number) => Promise<unknown>,
    change: (change: Record<string, unknown>) => Promise<unknown>,
    finish: (user: Id | null) => Promise<unknown>,
    find: (name: string, number: string | null) => Promise<unknown>,
    jobs: (job: Id) => Promise<unknown>,
    opensSeveral: () => boolean, // whether whoever is there opens several departments
    erase: (change: Erasure) => Promise<unknown>
};

/** the words of a refusal, and whether what failed may have gone through all the same */
export type PeopleWords = { of: (error: unknown) => string, isUnknown: (error: unknown) => boolean, unknown: string };

// The door's own words for what was shown and isn't so any more, and what is said when that can't be looked at.
const CHANGED = 'Something changed since you opened this. Please look at it again. Nothing was saved.';
const UNCHECKED = "Kvell couldn't check that this is still right first. Nothing was saved.";

const NOTHING: People = { page: null, reading: false, error: '', readingOlder: false, olderError: '', finding: false, found: null, findError: '', answer: null };

/**
 * The calls of People and access, made one way by every part (docs/engineering/access-door.md): kvellSalesforceApp hands it
 * KvellPeople's, and the preview its own door's. Each step is handed to `show`, whole, for the screen to draw. It holds to this:
 * - nothing is said to be done before the door says so, and what the door says is said as it says it;
 * - after any answer but a warning the page is read again before the answer is given, so what is shown beside it is as it is now;
 * - a change the door can't tell was decided on something old (a removal) is checked first against the page read again;
 * - an answer landing after a newer reading began changes nothing;
 * - someone found is looked for again after any refusal to erase them, once it has been said, so the next try is on what is so now (DATA-82);
 * - their jobs are asked for only by whoever opens several departments: to anyone else the door gives none.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export function peopleDesk(calls: PeopleCalls, show: (people: People) => void, words: PeopleWords): (work: PeopleWork) => Promise<PeopleAnswer | null> {
    let held = NOTHING;
    let newest = 0;
    let newestFind = 0;
    let lastFind: { name: string, number: string | null } = { name: '', number: null };
    const tell = (more: Partial<People>) => show((held = { ...held, ...more }));

    /** The page read again; false when it couldn't be, or a newer reading began. */
    async function read(): Promise<boolean> {
        const ticket = ++newest;
        tell({ reading: true, error: '', olderError: '', readingOlder: false });
        try {
            const page = await calls.page() as PeoplePage; // KvellPeople.page's answer, which refuses by throwing
            if (ticket !== newest) return false;
            tell({ page, reading: false });
            return true;
        } catch (e) {
            // What was shown may not be so any more, and a decision is made on what is shown: it goes.
            if (ticket === newest) tell({ page: null, reading: false, error: words.of(e) });
            return false;
        }
    }

    /** The entries before those held, put before them; `from` is where they start in the whole record. */
    async function older(): Promise<void> {
        const from = held.page?.salesforce?.from;
        if (!from || held.readingOlder) return;
        const ticket = newest;
        tell({ readingOlder: true, olderError: '' });
        try {
            const found = await calls.older(from) as { from: number | null, record: RecordEntry[] }; // KvellPeople.older's answer
            const { page } = held;
            if (ticket !== newest || !page?.salesforce) return;
            tell({ readingOlder: false, page: { ...page, record: [...found.record, ...(page.record ?? [])], salesforce: { ...page.salesforce, from: found.from ?? 0 } } });
        } catch (e) {
            if (ticket === newest) tell({ readingOlder: false, olderError: words.of(e) });
        }
    }

    /** Who has the name, and their jobs. They are erased as of the first of the two, so a job changed or joined in between is refused. */
    async function lookFor({ name, number }: typeof lastFind): Promise<Found> {
        const found = await calls.find(name, number) as Found; // KvellPeople.findToErase's answer, which refuses by throwing
        if (found.found !== 'one' || !found.id || !calls.opensSeveral()) return found;
        const { jobs } = await calls.jobs(found.id) as { jobs: Job[] }; // KvellOnePerson.jobsOf's answer, which refuses by throwing
        return { ...found, jobs };
    }

    async function find(name: string, number: string | null): Promise<void> {
        const ticket = ++newestFind;
        lastFind = { name, number };
        tell({ finding: true, found: null, findError: '' });
        try {
            const found = await lookFor(lastFind);
            if (ticket === newestFind) tell({ finding: false, found });
        } catch (e) {
            if (ticket === newestFind) tell({ finding: false, findError: words.of(e) });
        }
    }

    /** After a refusal said beside whoever was found: they stay meanwhile, `finding`, so nothing is sent on what was so before. */
    async function lookAgain(id: Id): Promise<void> {
        const ticket = ++newestFind;
        const again = await lookFor(lastFind).catch(() => null);
        if (ticket === newestFind) tell({ finding: false, found: again?.id === id ? again : null });
    }

    return async (work) => {
        if (work.do === 'read') await read();
        else if (work.do === 'older') await older();
        else if (work.do === 'find') await find(work.name, work.number);
        else {
            let answer: PeopleAnswer;
            if (work.do === 'change' && work.stillSo) {
                const isRead = await read();
                if (!isRead || !work.stillSo(held.page as PeoplePage)) { // a page read is there (the cast)
                    answer = { token: work.token, ok: false, kind: isRead ? 'changed' : 'refused', message: isRead ? CHANGED : UNCHECKED };
                    tell({ answer });
                    return answer;
                }
            }
            try {
                const said = await (work.do === 'finish' ? calls.finish(work.user ?? null) : work.do === 'erase' ? calls.erase(work.change) : calls.change(work.change)) as Omit<PeopleAnswer, 'token'>;
                answer = { ...said, token: work.token, ok: said?.ok === true };
            } catch (e) {
                answer = { token: work.token, ok: false, kind: 'refused', message: words.isUnknown(e) ? words.unknown : words.of(e) };
            }
            if (answer.kind !== 'warn' && !(await read()) && answer.ok) answer.unread = true;
            if (work.do !== 'erase') tell({ answer });
            // Nobody is found once they are erased, nor once they changed: whoever asks looks for them again, as the door says.
            else if (answer.ok || answer.kind === 'changed') tell({ answer, found: null });
            else {
                tell({ answer, finding: true });
                void lookAgain(work.change.erase);
            }
            return answer;
        }
        return null;
    };
}
