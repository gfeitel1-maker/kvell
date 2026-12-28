import type { Id } from 'kvell/types';
import type { PeopleWords } from 'c/kvellPeopleDesk';
import type { MoveLeft } from 'c/kvellPeopleWords';

// ---------- what the calls give (docs/engineering/access-move.md, "The calls the page makes") ----------

/** why someone opens a location today: the old permission, owning it, its being open to every admin, being chosen; or, alone, the part's own settings, or looking without saving */
export type Reason = 'old' | 'owns' | 'everyone' | 'chosen' | 'salesforce' | 'look';
export type After = 'inCharge' | 'above' | 'letIn';
export type MovePlace = { Id: Id | null, Name: string | null, Zone?: string | null };
/** everyone there is, before the move; after it only those the check names, with no more than a name, or `Erased` */
export type MovePerson = { Id: Id, Name: string | null, Email: string | null, Uses?: 'yes' | 'unknown' | 'otherSet' | 'no', Through?: string[], Old?: boolean, Mail?: boolean, Runner?: boolean, CameIn?: boolean, Changed?: string | null, Erased?: true };
export type MoveAsk = { What: string, User?: Id, Location?: Id | null, Users?: Id[] };
/** a person and a location open today or after; `Why` is there only where the two differ, null while that waits for an answer or can't be explained */
export type MoveOpen = { User: Id, Location: Id, Today: Reason[], After: After | null, Why?: 'leftOut' | 'notSuper' | 'noName' | 'gain' | null };
/** the draft's answers, all of them, as the door keeps them */
export type Answers = {
    Keep?: { User: Id, Yes: boolean }[], Places?: { User: Id, Location: Id, As: 'inCharge' | 'letIn' | 'leaveOut' }[], Supers?: { User: Id, Yes: boolean }[], One?: boolean,
    Same?: { Users: Id[], Yes: boolean }[], Gains?: { User: Id, Location: Id }[], Zone?: string, Name?: string, Titles?: { Location: Id | null, Title: string }[]
};
type Checked = { opens: { User: Id, Location: Id, After: After | null, Now: After | null, Entry?: { At: string, By?: Id, What: string } | null }[], supers: { said: Id[], now: Id[] }, leftOut: Id[] };
/** what only the page in Salesforce holds, before the move and after it */
export type InSalesforce = {
    queue?: string, stopped?: { at: string, why: string | null, message: string } | null, fromFile?: Id[],
    running?: boolean, left?: MoveLeft[], seesAll?: { count: number, people: { name: string | null }[] }, seenPast?: { people: number, most: { name: string | null, count: number, first: string[] }[] } | null, sharesAt?: string | null, looked?: { at: string, by: Id } | null
};
export type Stage = 'looking' | 'draft' | 'holding' | 'moved' | 'done';
/** the page: `stage` says which of the rest is there */
export type MovePage = {
    ok: true, me: Id, stage: Stage, until: string, zone: string | null, locations?: MovePlace[], people?: MovePerson[], salesforce?: InSalesforce, cloudflare?: { thrownAway?: boolean, typedGone?: boolean, oldSetting?: boolean, settings?: string[] },
    shares?: { Id: Id, Location: Id, To: string }[], answers?: Answers, draft?: number, ask?: MoveAsk[], opens?: MoveOpen[], notOver?: { User: Id, Why: 'off' | 'noName', Locations: Id[] }[], nobody?: Id[],
    center?: { zone?: string | null, parts: { Id: Id, Name?: string | null, Under?: Id | null }[], users: { Id: Id, Person: Id, Super: boolean }[], positions: { Id: Id, Part: Id, Title: string }[] }, lookedAt?: string | null, mark?: string | null,
    check?: Checked
};

// ---------- what the screen asks, and is shown ----------

/** one answer given on the page; null takes back what was said */
export type Edit =
    | { q: 'keep', users: Id[], yes: boolean } | { q: 'place', user: Id, location: Id, as: 'inCharge' | 'letIn' | 'leaveOut' } | { q: 'super', user: Id, yes: boolean | null } | { q: 'one', yes: boolean }
    | { q: 'same', users: [Id, Id], yes: boolean | null } | { q: 'gain', user: Id, location: Id, yes: boolean } | { q: 'zone', zone: string } | { q: 'name', name: string } | { q: 'title', location: Id | null, title: string };
/** `open` as the page is shown and `close` as it goes; `sawGone`, the typing began with the line that names were cleared already on the page; the rest is one change each */
export type MoveWork = { do: 'open' } | { do: 'close' } | { do: 'read' } | { do: 'answer', edit: Edit, sawGone?: boolean } | { do: 'keepAnswers' } | { do: 'look' } | { do: 'add', email: string } | { do: 'yes' } | { do: 'goOn' } | { do: 'sayLooked' };
type Change = Exclude<MoveWork['do'], 'open' | 'close' | 'read' | 'answer' | 'keepAnswers'>;
/** what became of a change, in the door's own words; `unknown`, it may have gone through all the same */
export type MoveSaid = { do: Change, ok: boolean, kind?: string, why?: string, message?: string, unknown?: boolean };

/**
 * what the screen is given: `page`, the last whole one; `stage`, how it stands now, which may be looking or holding while `page` is still the last whole
 * one; `now`, the part's own fields of that; `before`, the page as it was before the facts last changed, to mark what is new against; `answers`, those
 * kept with every one still being kept laid over them; `answerProblem`, why the last couldn't be; `ranOut`, a yes ended with nothing moved and no reason given;
 * `unheard`, a yes had no answer and no page was read since, so it may have been taken
 */
export type Move = {
    page: MovePage | null, stage: Stage | null, now: InSalesforce | null, before: MovePage | null, answers: Answers, isKeeping: boolean, unkept: number, answerProblem: string,
    reading: boolean, error: string, sending: Change | '', answer: MoveSaid | null, ranOut: boolean, unheard: boolean
};

/** the move's two calls (KvellMove), however a part makes them */
export type MoveCalls = { page: () => Promise<unknown>, change: (change: Record<string, unknown>) => Promise<unknown> };

const NOTHING: Move = { page: null, stage: null, now: null, before: null, answers: {}, isKeeping: false, unkept: 0, answerProblem: '', reading: false, error: '', sending: '', answer: null, ranOut: false, unheard: false };
/** How often a page that is looking, holding or tidying is read again. */
const AGAIN_AFTER = 5000;
/** How often an answer is sent again when another tab kept some in between. */
const TRIES = 3;
const NOT_KEPT_YET = 'Your last answer isn\'t kept yet, so nothing was moved. Press "Send my answers again", then look again before you say yes.';

const isWaiting = (stage: Stage): boolean => stage === 'looking' || stage === 'holding';
/** What the facts came to, without the answers: when this differs, something changed in the center itself. */
const factsOf = (p: MovePage): string => JSON.stringify([
    p.locations, (p.people ?? []).map((x) => JSON.stringify({ ...x, CameIn: null, Changed: null })).sort(), (p.opens ?? []).filter((o) => o.Today.length).map((o) => JSON.stringify([o.User, o.Location, o.Today])).sort(), p.shares, p.notOver
]);

/** What an answer is about: a later one about the same takes its place. */
function about(edit: Edit): string {
    if (edit.q === 'keep' || edit.q === 'same') return JSON.stringify([edit.q, [...edit.users].sort()]);
    if (edit.q === 'place' || edit.q === 'gain') return JSON.stringify([edit.q, edit.user, edit.location]);
    if (edit.q === 'super') return JSON.stringify([edit.q, edit.user]);
    return edit.q === 'title' ? JSON.stringify([edit.q, edit.location]) : edit.q;
}

/** The list with this said in the place of what was said of the same; `said` null only takes that out. */
function put<T>(list: T[] | undefined, isSame: (one: T) => boolean, said: T | null): T[] {
    const held = list ?? [];
    const at = held.findIndex(isSame);
    if (said === null) return held.filter((one) => !isSame(one));
    return at < 0 ? [...held, said] : held.map((one, i) => (i === at ? said : one));
}

/** Who is said to be a super admin, and is kept: the yes to one super admin is to them alone, and names them (c/kvellMoveWords). */
export const superIds = (answers: Answers): Id[] => (answers.Supers ?? []).filter((s) => s.Yes && answers.Keep?.find((k) => k.User === s.User)?.Yes !== false).map((s) => s.User).sort();
const supersIn = (answers: Answers): string => JSON.stringify(superIds(answers));
/** So it is taken back where another answer changes who that is. */
const oneHeld = (was: Answers, now: Answers): Answers => (was.One && supersIn(was) !== supersIn(now) ? { ...now, One: false } : now);

/** The answers with one more given, everything else as it was: the door keeps all of them at once. */
export function answered(answers: Answers, edit: Edit): Answers {
    switch (edit.q) {
        case 'keep':
            return oneHeld(answers, { ...answers, Keep: edit.users.reduce((list, User) => put(list, (k) => k.User === User, { User, Yes: edit.yes }), answers.Keep ?? []) });
        case 'place':
            return { ...answers, Places: put(answers.Places, (p) => p.User === edit.user && p.Location === edit.location, { User: edit.user, Location: edit.location, As: edit.as }) };
        case 'super':
            return oneHeld(answers, { ...answers, Supers: put(answers.Supers, (s) => s.User === edit.user, edit.yes === null ? null : { User: edit.user, Yes: edit.yes }) });
        case 'one':
            return { ...answers, One: edit.yes };
        case 'same':
            return { ...answers, Same: put(answers.Same, (s) => edit.users.every((id) => s.Users.includes(id)), edit.yes === null ? null : { Users: edit.users, Yes: edit.yes }) };
        case 'gain':
            return { ...answers, Gains: put(answers.Gains, (g) => g.User === edit.user && g.Location === edit.location, edit.yes ? { User: edit.user, Location: edit.location } : null) };
        case 'zone':
            return { ...answers, Zone: edit.zone };
        case 'name':
            return { ...answers, Name: edit.name };
        case 'title':
            return { ...answers, Titles: put(answers.Titles, (t) => t.Location === edit.location, { Location: edit.location, Title: edit.title }) };
    }
}

/**
 * The calls of a center's move to People and access, made one way by every part (docs/engineering/access-move.md): kvellSalesforceApp hands it
 * KvellMove's, and the preview its own. Each step is handed to `show`, whole, for the screen to draw. It holds to this:
 * - an answer is shown as given at once and stays given until the door has it: a refusal, a lost connection or another tab never loses one,
 *   and it is held here, not in the screen, so leaving the page loses none either; once the page can be read again it is sent again;
 * - answers are sent one save at a time, each with all there are; when another tab kept some in between, what was just answered is laid over theirs and sent again;
 * - after every change the page is read again before what became of it is said, so nothing is said to be moved before the page says so;
 * - one change at a time: a second yes isn't sent;
 * - while Kvell looks, holds or tidies, the page is asked for again every few seconds, for as long as it is shown, and what it last showed stays;
 * - an answer landing after a newer reading began changes nothing;
 * - names an erasure cleared are said to be until one is typed after that was shown: one begun before, and only handed over or sent again since, is no sign that it was seen.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export function moveDesk(calls: MoveCalls, show: (move: Move) => void, words: PeopleWords): (work: MoveWork) => Promise<void> {
    let held = NOTHING;
    let newest = 0;
    let isShown = false;
    let isFresh = false; // the next page starts what is new afresh: "Look again" was pressed
    let timer: ReturnType<typeof setTimeout> | undefined;
    let adding = ''; // the email of someone just added here, until the page has them
    const added = new Set<Id>(); // everyone added here: nothing new to whoever did it
    const edits = new Map<string, Edit>(); // given, and not known to be kept
    let oneFor = ''; // whom the held yes to one super admin was given for (supersIn)
    let isTypedGone = false; // an erasure cleared what was typed, and nothing was typed since that was shown
    const tell = (more: Partial<Move>) => show((held = { ...held, ...more }));
    /** That to one super admin last, since the others say who that is. */
    const laidOver = (answers: Answers | undefined): Answers => [...edits.values()].sort((a, b) => Number(a.q === 'one') - Number(b.q === 'one')).reduce(answered, answers ?? {});

    function again(): void {
        clearTimeout(timer);
        if (!isShown) return;
        timer = setTimeout(() => {
            if (held.sending || held.reading) again();
            else void read();
        }, AGAIN_AFTER);
    }

    /** An earlier page with those added here since, who are no change to the center. */
    function withAdded(was: MovePage, page: MovePage): MovePage {
        const isMissing = (id: Id): boolean => added.has(id) && !was.people?.some((p) => p.Id === id);
        return { ...was, people: [...(was.people ?? []), ...(page.people ?? []).filter((p) => isMissing(p.Id))], opens: [...(was.opens ?? []), ...(page.opens ?? []).filter((o) => isMissing(o.User))] };
    }

    /** What is new is marked against the page held when the center itself last changed. */
    function changedFrom(page: MovePage): MovePage | null {
        const had = held.page;
        if (page.stage !== 'draft' || !had?.lookedAt || had.stage !== 'draft') return null;
        for (const p of page.people ?? []) if (adding && p.Email?.toLowerCase() === adding && !had.people?.some((x) => x.Id === p.Id)) added.add(p.Id);
        const was = withAdded(had, page);
        const isChanged = Boolean(page.lookedAt) && factsOf(was) !== factsOf(page);
        return isChanged ? was : isFresh || !held.before ? null : withAdded(held.before, page);
    }

    /** The page, still saying that typed names were cleared where the door has stopped too soon. */
    function withTypedGone(page: MovePage): MovePage {
        if (page.cloudflare?.typedGone && !held.page?.cloudflare?.typedGone) isTypedGone = true;
        return isTypedGone && page.cloudflare ? { ...page, cloudflare: { ...page.cloudflare, typedGone: true } } : page;
    }

    /** The page read again; false when it couldn't be, or a newer reading began. */
    async function read(): Promise<boolean> {
        const ticket = ++newest;
        clearTimeout(timer);
        tell({ reading: true });
        try {
            const page = await calls.page() as MovePage; // KvellMove.page's answer, which refuses by throwing
            if (ticket !== newest) return false;
            const ranOut = held.stage === 'holding' ? page.stage === 'draft' && !page.salesforce?.stopped : held.ranOut && page.stage === 'draft';
            const common = { stage: page.stage, now: page.salesforce ?? null, reading: false, error: '', ranOut, unheard: false };
            if (isWaiting(page.stage)) tell(held.page ? common : { ...common, page });
            else {
                const one = edits.get('one');
                if (one?.q === 'one' && one.yes && supersIn(laidOver(page.answers)) !== oneFor) edits.delete('one'); // another tab made it someone else
                // Together, not one by one: one that matches alone may be what puts right what another takes back.
                if (page.stage !== 'draft' || JSON.stringify(laidOver(page.answers)) === JSON.stringify(page.answers ?? {})) edits.clear();
                tell({ ...common, page: withTypedGone(page), before: changedFrom(page), answers: laidOver(page.answers), unkept: edits.size, ...(edits.size ? {} : { answerProblem: '' }) });
                isFresh = false;
            }
            if (isWaiting(page.stage) || page.salesforce?.running) again();
            return true;
        } catch (e) {
            if (ticket !== newest) return false;
            // A connection lost leaves what is shown; a refusal says it isn't theirs to see any more.
            tell({ reading: false, error: words.of(e), ...(words.isUnknown(e) ? {} : { page: null, stage: null, now: null, before: null }) });
            if (words.isUnknown(e) && held.stage && (isWaiting(held.stage) || held.now?.running)) again();
            return false;
        }
    }

    /** Sends every answer not kept yet, and reads the page again: once more for those given meanwhile. */
    async function keepAnswers(): Promise<void> {
        if (held.isKeeping || held.sending) return;
        tell({ isKeeping: true, answerProblem: '' });
        for (let tries = 0; edits.size && held.page?.stage === 'draft' && held.stage === 'draft';) {
            const sent = [...edits];
            let said: { ok: boolean, why?: string, message?: string };
            try {
                said = await calls.change({ do: 'answer', answers: laidOver(held.page.answers), draft: held.page.draft }) as typeof said; // KvellMove.change's answer
            } catch (e) {
                said = { ok: false, message: words.of(e) };
            }
            if (said.ok) for (const [key, edit] of sent) if (edits.get(key) === edit) edits.delete(key);
            const isRead = await read();
            if (said.ok && !isRead) break; // the draft's number isn't known: the page read again sends the rest
            if (said.ok || !edits.size) continue;
            if (said.why === 'shown' && isRead && ++tries < TRIES) continue;
            tell({ answerProblem: said.message ?? words.unknown });
            break;
        }
        tell({ isKeeping: false, unkept: edits.size });
    }

    async function change(work: Extract<MoveWork, { do: Change }>): Promise<void> {
        if (held.sending) return;
        if (work.do === 'yes' && (edits.size || held.isKeeping)) {
            tell({ answer: { do: 'yes', ok: false, kind: 'refused', why: 'unkept', message: NOT_KEPT_YET } });
            return;
        }
        const mark = held.page?.mark;
        tell({ sending: work.do, answer: null, ranOut: false });
        isFresh = work.do === 'look';
        let answer: MoveSaid;
        try {
            const said = await calls.change(work.do === 'yes' ? { do: 'yes', mark } : { ...work }) as Omit<MoveSaid, 'do'>; // KvellMove.change's answer
            answer = { ...said, do: work.do, ok: said?.ok === true };
        } catch (e) {
            answer = { do: work.do, ok: false, kind: 'refused', message: words.of(e), ...(words.isUnknown(e) ? { unknown: true } : {}) };
        }
        if (work.do === 'yes' && answer.unknown) held = { ...held, unheard: true }; // until a page is read, by this reading or a later one
        adding = work.do === 'add' && answer.ok ? work.email.trim().toLowerCase() : '';
        const isRead = await read();
        adding = '';
        // A yes that was taken, with no page read since to say more: it is being moved, and the page is asked for again.
        const isUnread = work.do === 'yes' && answer.ok && !isRead && held.error !== '' && held.stage === 'draft';
        tell({ sending: '', answer, ...(isUnread ? { stage: 'holding' } : {}) });
        if (isUnread) again();
        if (edits.size) await keepAnswers(); // given while that was sent
    }

    return async (work) => {
        if (work.do === 'open') {
            isShown = true;
            await read();
            if (edits.size) await keepAnswers();
        } else if (work.do === 'close') {
            isShown = false;
            clearTimeout(timer);
            if (held.answer) tell({ answer: null }); // said once
        } else if (work.do === 'read') {
            if (await read() && edits.size) await keepAnswers();
        }
        else if (work.do === 'keepAnswers') await keepAnswers();
        else if (work.do === 'answer') {
            const now = answered(held.answers, work.edit); // as the page shows it, so the same with a connection and without
            if (work.edit.q === 'one') oneFor = supersIn(held.answers);
            edits.delete(about(work.edit)); // the last given is laid over last
            edits.set(about(work.edit), work.edit);
            if (held.answers.One && !now.One) edits.set('one', { q: 'one', yes: false }); // taken back, by this or by itself
            if (work.sawGone) isTypedGone = false;
            tell({ answers: laidOver(held.page?.answers), unkept: edits.size });
            await keepAnswers();
        } else await change(work);
    };
}
