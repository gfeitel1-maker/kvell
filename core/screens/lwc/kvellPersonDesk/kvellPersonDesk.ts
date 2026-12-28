import type { DateText, Id, Records } from 'kvell/types';
import type { SalesforceLists } from 'c/kvellRecords';
import { toCenterData } from 'c/kvellRecords';
import { takenFrom } from 'c/kvellRules';

/** a department someone can open */
export type Department = { id: Id, name: string };

/** the departments whoever is signed in can open, and the one shown; carried with the records only where they open more than one, in a center moved over */
export type Departments = { here: Id, all: Department[] };

/** one job of someone who has several, as the door gives them (KvellOnePerson.jobsOf): which teacher, where, who joined it and when, and the ID number it had before */
export type Job = { id: Id, location: Id, by: string | null, at: string, number: string };

/** another department's cards, read as this person may read them: its records, its own today, and when that was */
export type Other = { location: Id, reading: boolean, error: string, data: Records | null, today: DateText | null, now: string };

/** what the card and the compare page ask for: the jobs of the teacher whose card is open; another department's cards; the two cards side by side; one person from now on (`keep`, whose ID number stays); or this job taken apart from the others */
export type PersonWork = { do: 'jobs', job: Id } | { do: 'cards', job: Id, location: Id } | { do: 'compare', job: Id, other: Id }
    | { do: 'join', job: Id, other: Id, keep: Id, isThere?: () => boolean } | { do: 'apart', job: Id, isThere?: () => boolean };

/** a load's `redo` (DATA-76): whose times are to be worked out again, from which day, the mark asked by, and every one-day record of theirs from then on */
export type Redo = { jobs: { teacherId: Id, from: DateText, mark?: number }[], covers: SalesforceLists[string], dayChanges: SalesforceLists[string] };

/** what became of a change, in the door's words: `said`, what taking apart has to say of their details; `unsure`, on Salesforce, the details the same on their cards of which it couldn't tell ("email") */
export type PersonAnswer = { did: 'join' | 'apart', ok: boolean, message?: string, said?: string, unsure?: string[] };

/** what the card and the compare page are given: whose card it is (`job`), their jobs (null until read), the department looked in, the two compared, and the last change's answer */
export type Person = { job: Id | null, reading: boolean, error: string, jobs: Job[] | null, other: Other | null, comparing: { other: Id, jobs: Job[] } | null, sending: boolean, answer: PersonAnswer | null };

/** another department's records as one reading gave them */
export type Cards = { location: Id | null | undefined, now: string, data: Records, today: DateText };

/** the door's calls (KvellOnePerson, and KvellController.loadCenter for the cards), however a part makes them */
export type PersonCalls = {
    jobs: (job: Id) => Promise<unknown>,
    cards: (location: Id) => Promise<Cards>,
    change: (change: Record<string, unknown>) => Promise<unknown>,
    /** once every change before this one is answered: when the records on screen were read */
    seen: (job: Id) => Promise<string | null>,
    /** the records on screen read again */
    again: () => Promise<unknown>,
    /** SHOW-855: the times of these departments' marked people worked out and kept, each from its own records; never refused aloud. Whether any was sent to be kept */
    workOut: (locations: Id[]) => Promise<boolean>
};

/** the words of a refusal, and whether what failed may have gone through all the same */
export type PersonWords = { of: (error: unknown) => string, isUnknown: (error: unknown) => boolean, unknown: string };

/** Before any card asked. */
export const NOBODY_YET: Person = Object.freeze({ job: null, reading: false, error: '', jobs: null, other: null, comparing: null, sending: false, answer: null });
const GONE = "Kvell couldn't read that. Please choose it again.";

/**
 * What a load says of departments, for the teacher's card (SHOW-850): only in a center moved over to People and access
 * (the door says `peopleAndAccess` in no other). `severalDepartments`, that the center has more than one, is for everyone
 * there; `departments`, their names, only for someone who opens more than one. Nothing at all otherwise.
 */
export function departmentsOf(answer: { location?: Id | null, locations?: readonly Department[], peopleAndAccess?: string, severalDepartments?: boolean } | null | undefined): { departments?: Departments, severalDepartments?: true } {
    if (!answer?.peopleAndAccess || !answer.location) return {};
    const all = answer.locations ?? [];
    // The door says `severalDepartments` to whoever opens only one of them; whoever opens two knows.
    return { ...(answer.severalDepartments || all.length > 1 ? { severalDepartments: true as const } : {}), ...(all.length < 2 ? {} : { departments: { here: answer.location, all: all.map(({ id, name }) => ({ id, name })) } }) };
}

/** Process each affected department once. Its keeper retains any unfinished
 * work for the next authorized read. Never retry an uncertain write here. */
export async function refreshDepartments(ids: readonly Id[], refresh: (id: Id) => Promise<boolean>): Promise<boolean> {
    let sent = false;
    for (const id of new Set(ids)) {
        try {
            if (await refresh(id)) sent = true;
        } catch {
            // The other jobs must still be checked if this department cannot be read.
        }
    }
    return sent;
}

/**
 * DATA-76: when each person marked in a load is taken, worked out from its records and sent to that department's door, which
 * keeps it for their other jobs. Never said: what isn't kept stays marked, for the next to open that department. The door
 * keeps what it is sent whole or not at all, so what it refuses is sent again person by person: one never holds up the rest.
 * Answers whether there was anything to send.
 */
export async function sendTaken(data: Records, redo: Redo, seen: string | null, send: (change: { taken: unknown[], seen: string | null }) => Promise<{ ok?: boolean, unknown?: boolean }>): Promise<boolean> {
    // Every one-day record of theirs, not only those of the dates read.
    const { covers, dayChanges } = toCenterData({ covers: redo.covers, dayChanges: redo.dayChanges }) as Records;
    const taken = redo.jobs.flatMap(({ teacherId, from, mark }) => {
        try {
            return takenFrom({ ...data, covers, dayChanges }, [teacherId], from).map((one) => ({ ...one, mark }));
        } catch {
            return []; // still marked
        }
    });
    if (!taken.length) return false;
    const { ok, unknown } = await send({ taken, seen });
    if (!ok && !unknown && taken.length > 1) for (const one of taken) await send({ taken: [one], seen });
    return true;
}

/** The earliest of these moments: a change is made on the oldest thing it was decided on. Null when one is missing. */
function earliest(moments: (string | null | undefined)[]): string | null {
    if (moments.some((m) => !m || Number.isNaN(Date.parse(m)))) return null;
    return (moments as string[]).reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a));
}

/**
 * One person with jobs in several departments (docs/engineering/access-one-person.md), asked for one way by every part: the teacher's
 * card and the compare page ask, and kvellSalesforceApp hands this KvellOnePerson's calls, the preview its own door's. Each step is
 * handed to `show`, whole. It holds to this:
 * - another department's cards come by the ordinary read of it, as this person, so nothing is read of one they can't open;
 * - who may, and whether it can be, is the door's to say, and a refusal is said in its words, never explained;
 * - the door is told what was on screen when it was decided: every job, and the oldest moment any of it was read;
 * - whatever the answer to a change, everything is read again before it is given;
 * - an answer about a card no longer open, or landing after a newer asking, changes nothing.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export function personDesk(calls: PersonCalls, show: (person: Person) => void, words: PersonWords): (work: PersonWork) => Promise<PersonAnswer | null> {
    let held = NOBODY_YET;
    let jobsRead = ''; // when the jobs held were read
    let newestJobs = 0;
    let newestCards = 0;
    let newestCompare = 0;
    const tell = (more: Partial<Person>) => show((held = { ...held, ...more }));

    const askJobs = (job: Id) => calls.jobs(job) as Promise<{ now: string, jobs: Job[] }>; // KvellOnePerson.jobsOf's answer

    async function readJobs(job: Id): Promise<void> {
        const ticket = ++newestJobs;
        tell({ reading: true, error: '' });
        try {
            const { now, jobs } = await askJobs(job);
            if (ticket !== newestJobs || held.job !== job) return;
            jobsRead = now;
            tell({ reading: false, jobs });
        } catch (e) {
            if (ticket === newestJobs && held.job === job) tell({ reading: false, jobs: null, comparing: null, error: words.of(e) });
        }
    }

    async function readCards(location: Id): Promise<void> {
        const ticket = ++newestCards;
        const last = held.other?.location === location ? held.other : null;
        tell({ other: { location, reading: true, error: '', data: last?.data ?? null, today: last?.today ?? null, now: last?.now ?? '' } });
        let other: Other;
        try {
            const cards = await calls.cards(location);
            other = cards.location === location
                ? { location, reading: false, error: '', data: cards.data, today: cards.today, now: cards.now }
                : { location, reading: false, error: GONE, data: null, today: null, now: '' }; // it doesn't open any more, so another was given
        } catch (e) {
            other = { location, reading: false, error: words.of(e), data: null, today: null, now: '' };
        }
        if (ticket === newestCards) tell({ other, ...(other.data ? {} : { comparing: null }) });
    }

    /** Both cards and both people's jobs, read now, then shown side by side. */
    async function compare(job: Id, other: Id): Promise<void> {
        const ticket = ++newestCompare;
        const { location } = held.other as Other; // the one it was chosen in
        await Promise.all([readCards(location), readJobs(job)]);
        let theirs: Job[] = [];
        let failed = '';
        try {
            const found = await askJobs(other);
            theirs = found.jobs;
            jobsRead = earliest([jobsRead, found.now]) ?? '';
        } catch (e) {
            failed = words.of(e);
        }
        const isStill = ticket === newestCompare && held.job === job && held.other?.location === location;
        if (!isStill) return;
        if (failed) tell({ error: failed, comparing: null });
        else if (!held.jobs || !held.other?.data) tell({ comparing: null });
        else if (!(held.other.data.teachers ?? []).some((t) => t.id === other)) tell({ comparing: null, error: GONE });
        else tell({ comparing: { other, jobs: theirs } });
    }

    async function tellOthers(locations: Id[]): Promise<void> {
        if (await calls.workOut(locations)) await calls.again();
    }

    async function change(work: Extract<PersonWork, { do: 'join' | 'apart' }>): Promise<PersonAnswer> {
        const { job } = work;
        const { jobs, comparing, other } = held;
        const read = [jobsRead, ...(work.do === 'join' ? [other?.now] : [])];
        const all = [job, ...(jobs ?? []).map((j) => j.id), ...(work.do === 'join' ? [work.other, ...(comparing?.jobs ?? []).map((j) => j.id)] : [])];
        const about = { jobs: all.filter((id, i) => all.indexOf(id) === i) };
        // Every department with a job of either, as read before the change.
        const concerned = [...(jobs ?? []), ...(work.do === 'join' ? comparing?.jobs ?? [] : [])].map((j) => j.location);
        if (work.do === 'join' && other) concerned.push(other.location);
        tell({ sending: true, answer: null });
        let answer: PersonAnswer;
        let isUnknown = false;
        try {
            const seen = earliest([await calls.seen(job), ...read]);
            const said = await calls.change(work.do === 'join' ? { do: 'join', one: job, other: work.other, keep: work.keep, ...about, seen } : { do: 'apart', job, ...about, seen }) as { ok?: boolean, message?: string, said?: string, unsure?: string[] }; // KvellOnePerson's answer
            answer = { did: work.do, ok: said?.ok === true, ...(said?.message ? { message: said.message } : {}), ...(said?.said ? { said: said.said } : {}), ...(said?.unsure?.length ? { unsure: said.unsure } : {}) };
        } catch (e) {
            isUnknown = words.isUnknown(e);
            answer = { did: work.do, ok: false, message: isUnknown ? words.unknown : words.of(e) };
        }
        await calls.again();
        // SHOW-855: nobody waits for the other departments, however long they take; then the records on screen are read once more, to tell of them.
        if (answer.ok || isUnknown) void tellOthers(concerned.filter((id, i) => concerned.indexOf(id) === i));
        if (held.job !== job) {
            tell({ sending: false });
            return answer;
        }
        if (answer.ok) {
            newestCards++; // the cards held are from before it
            tell({ comparing: null, other: null });
            await readJobs(job);
        } else if (work.do === 'join' && held.comparing) await compare(job, work.other);
        else await readJobs(job);
        tell({ sending: false, ...(held.job === job ? { answer } : {}) });
        return answer;
    }

    return async (work) => {
        if (work.job !== held.job) {
            newestCards++;
            newestCompare++;
            jobsRead = '';
            held = { ...NOBODY_YET, job: work.job, sending: held.sending };
        }
        if (work.do === 'jobs') await readJobs(work.job);
        else if (work.do === 'cards') {
            tell({ answer: null, comparing: null });
            await readCards(work.location);
        } else if (work.do === 'compare') {
            if (held.sending || !held.other) return null;
            tell({ answer: null, comparing: null }); // never the last two cards while these are read
            await compare(work.job, work.other);
        } else if (!held.sending) return change(work);
        return null;
    };
}
