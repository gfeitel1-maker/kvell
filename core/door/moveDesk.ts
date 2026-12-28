/**
 * The page of a center's move to People and access (docs/engineering/access-move.md, "The calls the page makes"), on
 * Cloudflare and in the preview: who may see it and until when, the draft, its mark, the yes, and the check after it.
 * What the move comes to, and the switch itself, are the door's (moveLook, moveOver, moveCheck).
 *
 * moveDesk(place) -> { ready(), arrive(person), callsFor(person), withoutTyped(), readAgain() }. `ready` is waited for before anything else of a call,
 * and works out once what takes waiting; `arrive` is told of everyone who opens Kvell; `callsFor` is what core/door/host.ts
 * is given as `move`. Everything is read again after each wait, since another call may have come between.
 *
 * What is kept, under the place's one key for it: whose the move is, a digest of the setting that opened it, its last day,
 * the draft, and once moved over what the yes was said to, as ids. A center with no move keeps nothing.
 */
import type { Door, Known, MoveAnswer, MoveCalls, MovedOver, MoveFrom, Problem } from 'kvell/door';
import { NO_MOVE, noMove, problemIn } from './host.ts';
import { isDate, isRecord } from './mayAccess.ts';
import { halfText } from './wholeName.ts';

/** One full email address, and nothing that could stand for more than one. */
export const NAMED_EMAIL = /^[^\s@,*?]+@[^\s@,*?]+\.[^\s@,*?]+$/;
/** How long a move stays open from the day in its setting, and its page after the switch. */
const DAYS_OPEN = 14;
const HOUR = 3600000;
/** Said in the place's log, holding nothing of the setting. */
export const NOT_A_MOVE = 'Kvell: KVELL_MOVE must hold a day and one full email address, like "2027-03-02 pat@example.com". It holds something else, so no move is open.';
export const NOT_YET = "Kvell: the day in KVELL_MOVE hasn't come yet, so no move is open.";
export const TOO_LATE = "Kvell: the day in KVELL_MOVE is more than 14 days ago, so no move is open. Set it again with today's day.";
export const SPENT = 'Kvell: KVELL_MOVE holds a day and an email that were used, ran out or were replaced before, so no move is open. Set it again with another day, today or up to 14 days ago.';
export const NOT_THEIRS = "Kvell: a move is open, and someone opened Kvell with another email than the one in KVELL_MOVE, so they weren't shown it.";
export const ALREADY_MOVED = 'Kvell: this center is moved over already, so KVELL_MOVE opens nothing. It can be deleted.';

const WORDS = {
    unreadable: "That didn't go through. Please reload the page and try again.",
    moved: 'This center is moved over already.',
    notMoved: "This center isn't moved over yet.",
    badEmail: "That isn't a full email address.",
    already: 'They are in the list already.',
    shown: 'Something changed since you read this. Please look at it again.',
    unanswered: 'Something still needs your answer.',
    unexplained: "Kvell can't explain a difference, so nothing was moved.",
    notKept: "Kvell couldn't keep who has access, so nothing was moved."
};
const KINDS: Partial<Record<keyof typeof WORDS, 'changed' | 'problem'>> = { shown: 'changed', unexplained: 'problem' };

/** A change on the page as it came in: each field is checked where it is read. */
type Asked = Partial<Record<'do' | 'answers' | 'draft' | 'email' | 'mark', unknown>>;
/** `typedGone`: an erasure took out what was typed, and no name or title has been typed since. */
interface Draft { number: number; answers: unknown; came: string[]; thrownAway: boolean; typedGone?: boolean }
/** The page, or its refusal. */
type MovePage = Awaited<ReturnType<MoveCalls['page']>>;
/** What is kept of a move: `draft` until the switch, `done` after it; neither once it ran out. */
interface KeptMove {
    /** Whose it is, by their sign-in's id. */
    by: string;
    setting: string;
    until: string;
    draft: Draft | null;
    done: (MovedOver & { said: Record<string, unknown> }) | null;
    /** Digests of the settings that open nothing any more. */
    spent: string[];
}

/** What the desk is given by the place it is in. */
export interface MovePlace {
    /** KVELL_MOVE, as it is set. */
    setting: unknown;
    /** The emails that hold the old permission, and whether its setting could be read. */
    old: { emails: string[]; isRead: boolean };
    /** The names of those two settings that are still there. */
    settings: string[];
    clock(): number;
    /** The door as it is now; asked for again after each wait. */
    door(): Door;
    /** Who Kvell knows, by id. */
    people(): Record<string, { email: string; name: string }>;
    /** Someone known from now on, as one who signs in is. */
    know(person: Known): void;
    /** Who signs in with an email. */
    personOf(email: string): Promise<Known>;
    recall(): unknown;
    remember(move: unknown): void;
    /** The switch, `move` and the newly `known` kept in one save, or none of it: throws then, the door back as it was. */
    save(move: unknown, known: Known[]): void;
    log(words: string): void;
    keep?: (problem: Problem) => void;
}

export interface MoveDesk {
    ready(): Promise<void>;
    arrive(person: Known): void;
    callsFor(person: Known): MoveCalls;
    /** The move to keep with an erasure: its draft without the names and titles typed into it, which may hold the person's; null when none is. */
    withoutTyped(): unknown;
    /** What is kept was written past the desk, so it is read again. */
    readAgain(): void;
}

export const plain = (email: string): string => email.trim().toLowerCase();
export const daysAfter = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * 24 * HOUR).toISOString().slice(0, 10);
/** The day it is where it is latest, and where it is earliest: a day has come once it has anywhere, and is over once it is everywhere. */
export const latestDay = (at: number): string => new Date(at + 14 * HOUR).toISOString().slice(0, 10);
export const earliestDay = (at: number): string => new Date(at - 12 * HOUR).toISOString().slice(0, 10);

export async function digestOf(text: string): Promise<string> {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
    return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Writes in a log, the same words at most once a minute: whoever follows it later finds them at the next call. */
export function sayingAgain(place: { log(words: string): void; clock(): number }): (words: string) => void {
    const said = new Map<string, number>();
    return (words) => {
        const last = said.get(words);
        if (last !== undefined && place.clock() - last < 60000) return;
        said.set(words, place.clock());
        place.log(words);
    };
}

/** The day and the email a setting holds, or null when it is anything but those two. */
export function moveSetting(setting: unknown): { day: string; email: string } | null {
    const [day, email, ...more] = String(setting ?? '').trim().split(/\s+/);
    return isDate(day) && email !== undefined && NAMED_EMAIL.test(email) && more.length === 0 ? { day, email: plain(email) } : null;
}

export function moveDesk(place: MovePlace): MoveDesk {
    const setting = String(place.setting ?? '').trim();
    const opened = moveSetting(setting);
    let digest = '';
    let runner = ''; // the id of whoever the setting names
    let holders: Known[] = [];
    let isReady: Promise<void> | null = null;
    let held: KeptMove | null | undefined; // as it is kept; undefined until it is read
    const say = sayingAgain(place);

    const kept = (): KeptMove | null => (held === undefined ? (held = (place.recall() as KeptMove | null) ?? null) : held); // as `keep` kept it
    function keep(move: KeptMove): KeptMove {
        place.remember(move);
        return (held = move);
    }
    const isMoved = (): boolean => place.door().state().access !== undefined;
    const latest = (): string => latestDay(place.clock());
    const earliest = (): string => earliestDay(place.clock());

    /** The move open now: a draft whose setting is there and still counts, or one made, until its last day. What ran out or was replaced is spent. */
    function current(): KeptMove | null {
        const was = kept();
        if (was?.done || isMoved()) {
            const shown = was?.done && was.until >= earliest() ? was : null;
            if (setting && shown?.setting !== digest) say(ALREADY_MOVED);
            return shown;
        }
        if (setting && !opened) say(NOT_A_MOVE);
        if (!was && !opened) return null;
        let now = was;
        if (now?.draft && now.until < earliest()) now = keep({ ...now, draft: null, spent: [...now.spent, now.setting] });
        if (!opened) return null;
        if (opened.day > latest()) {
            say(NOT_YET);
            return null;
        }
        const until = daysAfter(opened.day, DAYS_OPEN);
        if (until < earliest() || now?.spent.includes(digest)) {
            say(until < earliest() ? TOO_LATE : SPENT);
            return null;
        }
        if (now?.draft && now.setting === digest) return now;
        const replaced = now?.draft ?? null;
        // Whose it still is keeps the answers; that someone could sign in while the last one was open says nothing of now.
        const draft = replaced && now?.by === runner ? { ...replaced, came: [] } : { number: 0, answers: {}, came: [], thrownAway: (replaced?.number ?? 0) > 0 };
        const spent = [...(now?.spent ?? []), ...(now && replaced ? [now.setting] : [])];
        return keep({ by: runner, setting: digest, until, draft, done: null, spent });
    }
    const seenBy = (person: Known): KeptMove | null => {
        const move = current();
        return move?.by === person.id ? move : null;
    };

    /** Nobody's load fails because a move couldn't be kept. */
    function showsTo(person: Known): boolean {
        try {
            return seenBy(person) !== null;
        } catch {
            return false;
        }
    }

    /** What the door can't know: who holds the old permission and has never signed in, and who has opened Kvell since. */
    const from = (person: Known, draft: Draft): { by: string } & MoveFrom => ({ by: person.id, old: waiting(), came: draft.came });
    const waiting = (): Known[] => holders.filter((p) => !Object.hasOwn(place.people(), p.id));

    async function draftPage(person: Known, move: KeptMove, draft: Draft): Promise<MovePage> {
        const look = place.door().moveLook(draft.answers, from(person, draft));
        const { facts, answer } = look;
        if (answer.Stop === 'unreadable') throw new Error('The move could not be read.');
        const { zone, parts, users, positions } = answer.Center;
        return {
            ok: true, me: person.id, stage: 'draft', until: move.until, zone,
            locations: facts.Locations, people: facts.People, shares: facts.Shares,
            answers: draft.answers, draft: draft.number,
            ask: answer.Ask, opens: answer.Opens, notOver: answer.NotOver, nobody: answer.Nobody,
            center: { parts, users, positions: positions.map(({ Id, Part, Title }) => ({ Id, Part, Title })) },
            lookedAt: look.at, mark: await digestOf(look.text),
            cloudflare: { thrownAway: draft.thrownAway, typedGone: draft.typedGone === true, oldSetting: place.old.isRead }
        };
    }

    async function page(person: Known): Promise<MovePage> {
        const move = seenBy(person);
        if (move?.draft) return draftPage(person, move, move.draft);
        if (!move?.done) return { ok: false, kind: 'refused', why: 'notYours', message: NO_MOVE };
        return { ok: true, me: person.id, stage: 'done', until: move.until, ...place.door().moveCheck(move.done, { by: person.id }), cloudflare: { settings: place.settings } };
    }

    async function change(person: Known, asked: unknown): Promise<MoveAnswer> {
        const does = isRecord(asked) ? (asked as Asked) : {};
        const no = (why: keyof typeof WORDS): MoveAnswer => {
            const kind = KINDS[why] ?? 'refused';
            if (kind === 'problem') return { ok: false, kind, why, message: `${WORDS[why]} For support: ${problemIn('KvellMove.change', new Error(why), { keep: place.keep, by: person.id }).code}.` };
            const nothing = does.do === 'yes' ? 'Nothing was moved.' : 'Nothing was saved.';
            return { ok: false, kind, why, message: WORDS[why].endsWith('nothing was moved.') ? WORDS[why] : `${WORDS[why]} ${nothing}` };
        };
        const move = seenBy(person);
        if (!move) return noMove(asked);
        if (halfText(asked)) return no('unreadable');
        const notFor = (stage: 'draft' | 'done'): MoveAnswer | null => (move[stage] ? null : no(stage === 'draft' ? 'moved' : 'notMoved'));

        if (does.do === 'answer') {
            if (typeof does.draft !== 'number' || !isRecord(does.answers) || !canBeRead(person, move, does.answers)) return no('unreadable');
            const refused = notFor('draft');
            if (refused) return refused;
            const draft = move.draft!; // there, as just asked
            if (does.draft !== draft.number) return no('shown');
            const { Name, Titles } = does.answers as Record<string, unknown>; // a record, as just asked
            const isTyped = Name !== undefined || Titles !== undefined;
            keep({ ...move, draft: { ...draft, answers: does.answers, number: draft.number + 1, typedGone: draft.typedGone === true && !isTyped } });
            return { ok: true };
        }
        if (does.do === 'look') return notFor('draft') ?? { ok: true };
        if (does.do === 'goOn' || does.do === 'sayLooked') return notFor('done') ?? { ok: true };
        if (does.do === 'add') {
            if (typeof does.email !== 'string') return no('unreadable');
            const refused = notFor('draft');
            if (refused) return refused;
            const email = plain(does.email);
            if (!NAMED_EMAIL.test(email)) return no('badEmail');
            const someone = await place.personOf(email);
            const now = seenBy(person);
            if (!now?.draft) return change(person, asked); // it ended, or was made, while this waited
            const listed = place.door().moveLook(now.draft.answers, from(person, now.draft)).facts.People;
            if (listed.some((p) => p.Id === someone.id || (p.Email !== null && plain(p.Email) === email))) return no('already');
            place.know(someone);
            return { ok: true };
        }
        if (does.do === 'yes' && typeof does.mark === 'string') return notFor('draft') ?? sayYes(person, does.mark, no);
        return no('unreadable');
    }

    /** Whether the answers can be read, by the move itself; when nothing can, whatever the answers, it is Kvell's own fault. */
    function canBeRead(person: Known, move: KeptMove, answers: unknown): boolean {
        const stop = (given: unknown) => place.door().moveLook(given, from(person, move.draft ?? { number: 0, answers: {}, came: [], thrownAway: false })).answer.Stop === 'unreadable';
        if (!stop(answers)) return true;
        if (stop({})) throw new Error('The move could not be read.');
        return false;
    }

    /** The yes: the mark is checked first, then the door works the same out again inside the switch. */
    async function sayYes(person: Known, mark: string, no: (why: keyof typeof WORDS) => MoveAnswer): Promise<MoveAnswer> {
        const read = seenBy(person)?.draft;
        if (!read) return no('moved');
        const { text, answer } = place.door().moveLook(read.answers, from(person, read));
        const digestNow = await digestOf(text);
        const move = seenBy(person); // whatever came while that waited
        if (!move) return noMove({ do: 'yes' });
        if (!move.draft) return no('moved');
        if (digestNow !== mark) return no('shown');
        const { answers } = move.draft;
        const newcomers = waiting();
        const done = place.door().moveOver(answers, { ...from(person, move.draft), text });
        if (!done.ok) return no(done.why);
        const { Keep, Places, Supers, One, Same, Gains, Zone: zone } = answers as Record<string, unknown>; // the move could read them; a name or a title typed isn't kept
        const Zone = answer.Stop !== 'unreadable' && zone === answer.Center.zone ? zone : undefined; // one that wasn't used could be any text
        const { day, opens, users, supers, entries } = done;
        const next: KeptMove = { ...move, until: daysAfter(done.day, DAYS_OPEN), draft: null, done: { day, opens, users, supers, entries, said: { Keep, Places, Supers, One, Same, Gains, Zone } }, spent: [...move.spent, move.setting] };
        try {
            place.save(next, newcomers.filter((p) => done.users.includes(p.id)));
        } catch {
            return no('notKept');
        }
        held = next;
        return { ok: true };
    }

    return {
        ready() {
            isReady ??= Promise.all([digestOf(setting), opened && place.personOf(opened.email), Promise.all(place.old.emails.map((email) => place.personOf(email)))]).then(([made, named, people]) => {
                digest = made;
                runner = named?.id ?? '';
                holders = people;
            });
            return isReady;
        },
        arrive(person) {
            try {
                const move = current();
                if (move?.draft && move.by !== person.id) say(NOT_THEIRS);
                if (move?.draft && !move.draft.came.includes(person.id)) keep({ ...move, draft: { ...move.draft, came: [...move.draft.came, person.id] } });
            } catch {
                // Not kept: they are told of again at their next call.
            }
        },
        callsFor: (person) => ({ shows: () => showsTo(person), page: () => page(person), change: (asked) => change(person, asked) }),
        withoutTyped() {
            const move = kept();
            if (!move?.draft) return null;
            const { Name, Titles, ...answers } = move.draft.answers as Record<string, unknown>; // `answer` kept only what is a record
            if (Name === undefined && Titles === undefined) return null;
            return { ...move, draft: { ...move.draft, answers, number: move.draft.number + 1, typedGone: true } };
        },
        readAgain: () => void (held = undefined)
    };
}
