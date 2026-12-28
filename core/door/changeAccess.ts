/**
 * Changes to access (docs/engineering/access-changes.md): asking, deciding, ending, removing, stepping down, taking a name out,
 * and a super admin having seen what was done from the account.
 * change(center, by, change, now) takes a center's access records and answers what they are after one change,
 * or why not. Who may do each is the access question's, asked of may() in mayAccess.ts; this says what a
 * change does. It alters nothing it is given and never throws: what it can't read is "unreadable".
 *
 * The doors call it only in a center moved over (docs/engineering/access-door.md); none is yet. The records it answers with share with the ones it was given whatever didn't change.
 * As in mayAccess.ts, ids are only ever compared, never used as an object's keys.
 *
 * nameSuper(center, user, now) is the way back in (docs/engineering/access-move.md): no change anyone can ask for, so `change` never comes to it.
 */
import { chainOf, isBlank, isDate, isId, isRecord, isSuper, may, mightBeSuper, onlyEntry, records, userWhoCounts } from './mayAccess.ts';
import type { Answer, Plain } from './mayAccess.ts';

export type Why =
    | 'unreadable' | 'notAUser' | 'notAllowed' | 'gone' | 'loop' | 'unknownPerson' | 'badDates' | 'already'
    | 'tooMany' | 'whichPerson' | 'lastSuperAdmin' | 'namesSomeone' | 'aboutYou';
type Warn = 'oneSuperAdmin' | null;
export type Changed = { ok: true; center: Plain; alone: boolean; warn: Warn } | { ok: false; why: Why };

/** What a change did: the records after it, and what its entry in the access record says beside when and who. */
interface Done {
    center: Plain;
    entry: { What: string; [field: string]: unknown };
    alone?: boolean;
    warn?: Warn;
}
type Outcome = Why | Done;

/** One change being made: what it was given, read once. */
interface Asking {
    center: Plain;
    /** Who is asking: their id, and their entry, which counts. */
    by: string;
    me: Plain;
    change: Plain;
    now: Plain;
    day: string;
    id: string;
    ask: (action: Plain) => Answer;
}

type ListName = 'parts' | 'users' | 'positions' | 'letIns' | 'requests' | 'record';
const LISTS_WITH_IDS: ListName[] = ['parts', 'users', 'positions', 'letIns', 'requests'];

/** The fields each kind of request uses, in the order they are kept. */
const WANTS = new Map<unknown, readonly (keyof Plain)[]>([
    ['hold', ['Position', 'User', 'SameAs', 'From', 'To']],
    ['letIn', ['Part', 'User', 'SameAs', 'From', 'To']],
    ['super', ['User', 'SameAs']],
    ['place', ['Part', 'Under']]
]);
/** The most requests that may wait: one sign-in's; everyone's; and everyone's where a super admin asks, who so always has places nobody else can fill. So nobody can ask until the page that decides on them is too large to open. */
const MOST_BY_ONE = 100;
const MOST_IN_ALL = 300;
const MOST_FOR_SUPERS = 400;
const REQUEST_FIELDS: readonly (keyof Plain)[] = ['Want', 'Part', 'Position', 'Under', 'User', 'SameAs', 'From', 'To', 'AskedBy', 'AskedAt'];

/** These fields of a record, those not given left out. */
const pick = (from: Plain, fields: readonly (keyof Plain)[]): Plain =>
    Object.fromEntries(fields.filter((f) => !isBlank(from[f])).map((f) => [f, from[f]]));

// ---- Writing: each answers new records, and leaves a list with nothing to change as it was.

const add = (center: Plain, list: ListName, entry: object): Plain => {
    const now = center[list];
    return { ...center, [list]: [...(Array.isArray(now) ? now : []), entry] };
};
/** Takes out the entries that match. One that isn't a record never does. */
function without(list: unknown, matches: (entry: Plain) => boolean): unknown {
    const goes = (e: unknown): boolean => isRecord(e) && matches(e);
    return Array.isArray(list) && list.some(goes) ? list.filter((e) => !goes(e)) : list;
}
function takeOut(center: Plain, list: ListName, matches: (entry: Plain) => boolean): Plain {
    const left = without(center[list], matches);
    return left === center[list] ? center : { ...center, [list]: left };
}
/** Puts these fields on every entry that matches. */
function set(center: Plain, list: ListName, matches: (entry: Plain) => boolean, fields: (entry: Plain) => Plain): Plain {
    const now = center[list];
    if (!Array.isArray(now)) return center;
    return { ...center, [list]: now.map((e: unknown) => (isRecord(e) && matches(e) ? { ...e, ...fields(e) } : e)) };
}
/** Someone whose name was taken out is known by it again, by every sign-in of theirs: they are let in once more. */
const nameBack = (center: Plain, person: unknown): Plain => {
    const now = center.users;
    if (!records(now).some((u) => u.Person === person && u.Erased !== undefined)) return center;
    const plain = (u: Plain): Plain => Object.fromEntries(Object.entries(u).filter(([field]) => field !== 'Erased'));
    return { ...center, users: (now as unknown[]).map((u) => (isRecord(u) && u.Person === person ? plain(u) : u)) };
};
/** Takes these users' holder entries out of every position that matches. */
const takeOutHolders = (center: Plain, isTheirs: (user: unknown) => boolean, matches: (position: Plain) => boolean = () => true): Plain => {
    const theirs = (h: Plain): boolean => isTheirs(h.User);
    return set(center, 'positions', (p) => matches(p) && records(p.Holders).some(theirs), (p) => ({ Holders: without(p.Holders, theirs) }));
};

/** These fields of a record as they were: one it never had is left out, and a null stays. */
const asItWas = (entry: Plain, fields: readonly (keyof Plain)[]): Plain =>
    Object.fromEntries(fields.filter((f) => entry[f] !== undefined).map((f) => [f, entry[f]]));
/** A record's id as the access record keeps it, under this name. */
const idAs = (name: string, entry: Plain): object => (entry.Id === undefined ? {} : { [name]: entry.Id });
const letInAsItWas = (l: Plain): object => ({ ...idAs('LetIn', l), ...asItWas(l, ['User', 'Part', 'From', 'To']) });

/** Takes away all these users hold and are let in to, and the requests that match; and says what went, as the access record keeps it. */
function takeAway(center: Plain, isTheirs: (user: unknown) => boolean, closes: (request: Plain) => boolean): { left: Plain; went: object } {
    const went = {
        Holders: records(center.positions).flatMap((p) =>
            records(p.Holders).filter((h) => isTheirs(h.User)).map((h) => ({ ...idAs('Position', p), ...asItWas(h, ['User', 'From', 'To']) }))
        ),
        LetIns: records(center.letIns).filter((l) => isTheirs(l.User)).map(letInAsItWas),
        Requests: records(center.requests).filter(closes).map((r) => pick(r, REQUEST_FIELDS))
    };
    let left = takeOutHolders(center, isTheirs);
    left = takeOut(left, 'letIns', (l) => isTheirs(l.User));
    left = takeOut(left, 'requests', closes);
    return { left, went: Object.fromEntries(Object.entries(went).filter(([, entries]) => entries.length > 0)) };
}

// ---- What a request asks for, read the same way when it is made and when it is decided.

/** A holder or a let-in whose time hasn't ended, whatever its From. */
const notEnded = (entry: Plain, day: string): boolean => isBlank(entry.To) || (isDate(entry.To) && entry.To >= day);

/** Whether a time that hasn't ended shares a day with the time asked for, whose dates are right. One whose first day can't be read might. */
const overlaps = (held: Plain, r: Plain, day: string): boolean => {
    const endsBefore = (to: unknown, from: unknown): boolean => isDate(to) && isDate(from) && to < from;
    return notEnded(held, day) && !endsBefore(held.To, r.From) && !endsBefore(r.To, held.From);
};

const personOf = (center: Plain, user: unknown): unknown => userWhoCounts(records(center.users), user)?.Person;
/** Whether any entry in users has this id, whether they count or not. */
const isInUsers = (center: Plain, user: unknown): boolean => records(center.users).some((u) => u.Id === user);

/** The person of someone plainly removed, whose sign-in is there exactly once. */
const removedPersonOf = (center: Plain, user: unknown): unknown => {
    const entry = onlyEntry(records(center.users), user);
    return entry?.Removed === true && isId(entry.Person) ? entry.Person : undefined;
};

/** The person of a sign-in a new one may be said to belong to: a user who counts, or someone removed, so nobody is ever added as a second person for want of a way to say it. */
const personHereOf = (center: Plain, user: unknown): unknown => personOf(center, user) ?? removedPersonOf(center, user);

/** The parts a request is about: each must be answered yes. */
const partsOf = (center: Plain, r: Plain): unknown[] => {
    if (r.Want === 'hold') return [onlyEntry(records(center.positions), r.Position)?.Part];
    return r.Want === 'place' ? [r.Part, r.Under] : [r.Part];
};

/** The checks of a request but the question's own, each its word when it fails and null when it passes. */
const checks = {
    position: ({ center, me }: Asking, r: Plain): Why | null => {
        if (r.Want !== 'hold' || onlyEntry(records(center.positions), r.Position)) return null;
        return isSuper(me) ? 'gone' : 'notAllowed';
    },
    loop: ({ center }: Asking, r: Plain): Why | null =>
        r.Want === 'place' && chainOf(records(center.parts), r.Under)?.has(r.Part) ? 'loop' : null,
    person: ({ center, now }: Asking, r: Plain): Why | null => {
        if (r.Want === 'place') return null;
        const isUser = isInUsers(center, r.User);
        const known = onlyEntry(records(now.known), r.User) && (!isUser || personHereOf(center, r.User) !== undefined);
        const sameAs = isBlank(r.SameAs) || (!isUser && personHereOf(center, r.SameAs) !== undefined);
        return known && sameAs ? null : 'unknownPerson';
    },
    dates: ({ day }: Asking, r: Plain): Why | null => {
        if (r.Want !== 'hold' && r.Want !== 'letIn') return null;
        const { From, To } = r;
        return isDate(From) && (isBlank(To) || (isDate(To) && To >= From && To >= day)) ? null : 'badDates';
    },
    already: ({ center, day }: Asking, r: Plain): Why | null => {
        const theirs = (entry: Plain): boolean => entry.User === r.User && overlaps(entry, r, day);
        const has = (): boolean => {
            switch (r.Want) {
                case 'super':
                    return isSuper(userWhoCounts(records(center.users), r.User));
                case 'hold':
                    return records(onlyEntry(records(center.positions), r.Position)?.Holders).some(theirs);
                case 'letIn':
                    return records(center.letIns).some((l) => l.Part === r.Part && theirs(l));
                default:
                    return onlyEntry(records(center.parts), r.Part)?.Under === r.Under;
            }
        };
        return has() ? 'already' : null;
    }
};

function ask(a: Asking): Outcome {
    const { center, change, by, now, id } = a;
    const uses = WANTS.get(change.want);
    if (!uses) return 'unreadable';
    const given: Plain = {
        Part: change.part, Position: change.position, Under: change.under, User: change.user, SameAs: change.sameAs, From: change.from, To: change.to
    };
    const request: Plain = pick({ ...pick(given, uses), Want: change.want, AskedBy: by, AskedAt: now.at }, REQUEST_FIELDS);
    const allowed = (): Why | null => {
        const actions: Plain[] = request.Want === 'super' ? [{ do: 'askSuper' }] : partsOf(center, request).map((part) => ({ do: 'ask', part }));
        return actions.every((action) => a.ask(action) === 'yes') ? null : 'notAllowed';
    };
    const waiting = (): Why | null => {
        const same = (r: Plain): boolean => (['Want', 'Part', 'Position', 'Under', 'User'] as const).every((f) => (r[f] ?? null) === (request[f] ?? null));
        const all = records(center.requests);
        if (all.some(same)) return 'already';
        if (all.filter((r) => r.AskedBy === by).length >= MOST_BY_ONE) return 'tooMany';
        return all.length >= (a.ask({ do: 'runAccess' }) === 'yes' ? MOST_FOR_SUPERS : MOST_IN_ALL) ? 'tooMany' : null;
    };
    const why =
        checks.position(a, request) ?? allowed() ?? checks.loop(a, request) ?? checks.person(a, request) ??
        checks.dates(a, request) ?? checks.already(a, request) ?? waiting();
    return why ?? { center: add(center, 'requests', { Id: id, ...request }), entry: { What: 'asked', ...request } };
}

/** Whether moving a part under another would open it to this person, by any sign-in of theirs, now or later. */
function moveOpensTo({ center, day }: Asking, person: unknown, r: Plain): boolean {
    const parts = records(center.parts);
    const own = chainOf(parts, r.Part);
    const gained = (part: unknown): boolean => Boolean(chainOf(parts, r.Under)?.has(part)) && !own?.has(part);
    const signIns = signInsOf(center, person);
    const theirs = (entry: Plain): boolean => signIns.has(entry.User) && notEnded(entry, day);
    return (
        records(center.positions).some((p) => gained(p.Part) && records(p.Holders).some(theirs)) ||
        records(center.letIns).some((l) => gained(l.Part) && theirs(l))
    );
}

/** The ids of every entry in users with this Person, whether it counts or not. */
const signInsOf = (center: Plain, person: unknown): Set<unknown> =>
    new Set(records(center.users).filter((u) => u.Person === person && isId(u.Id)).map((u) => u.Id));

function decide(a: Asking): Outcome {
    const { center, change, me, id } = a;
    if (a.ask({ do: 'runAccess' }) !== 'yes') return 'notAllowed';
    const request = onlyEntry(records(center.requests), change.request);
    if (!request) return 'gone';
    if (typeof change.yes !== 'boolean') return 'unreadable';
    const decided = takeOut(center, 'requests', (r) => r === request);
    const kept = pick(request, REQUEST_FIELDS);
    if (!change.yes) return { center: decided, entry: { What: 'refused', ...kept } };
    if (!WANTS.has(request.Want)) return 'unreadable';

    /** Someone not in users yet, whom a yes adds. */
    const isNew = request.Want !== 'place' && !isInUsers(center, request.User);
    /** Someone removed, whom a yes brings back. */
    const isBack = request.Want !== 'place' && removedPersonOf(center, request.User) !== undefined;
    const forPerson = (): unknown => {
        if (request.Want === 'place') return moveOpensTo(a, me.Person, request) ? me.Person : personOf(center, request.AskedBy);
        if (isBack) return removedPersonOf(center, request.User);
        if (!isNew) return personOf(center, request.User);
        return isBlank(request.SameAs) ? id : personHereOf(center, request.SameAs);
    };
    let alone = false;
    const allowed = (): Why | null => {
        const about: Plain = { askedBy: request.AskedBy, forPerson: forPerson() };
        const answers =
            request.Want === 'super' ? [a.ask({ do: 'decideSuper', ...about })] : partsOf(center, request).map((part) => a.ask({ do: 'decide', ...about, part }));
        alone = answers.includes('alone');
        return answers.includes('no') ? 'notAllowed' : null;
    };
    const whichPerson = (): Why | null => (isNew && change.sameAs !== (request.SameAs ?? null) ? 'whichPerson' : null);
    const why =
        checks.position(a, request) ?? checks.person(a, request) ?? allowed() ?? checks.loop(a, request) ??
        checks.dates(a, request) ?? checks.already(a, request) ?? whichPerson();
    if (why) return why;

    const entry: Done['entry'] = { What: 'approved', ...kept };
    if (alone) entry['Alone'] = true;
    if (isNew && isBlank(request.SameAs)) entry['NewPerson'] = true;
    if (isBack) entry['Back'] = true;
    if (!isNew && !isBack) return { center: give(decided, request, id), entry, alone };
    // Whatever was already there in their name goes first, so being added, or back, opens nothing.
    const isTheirs = (x: unknown): boolean => x === request.User;
    const { left, went } = takeAway(decided, isTheirs, (r) => isTheirs(r.AskedBy));
    const plain = { Super: false, Removed: false };
    const ready = isNew
        ? add(left, 'users', { Id: request.User, Person: forPerson(), ...plain })
        : set(left, 'users', (u) => isTheirs(u.Id), () => plain);
    return { center: give(nameBack(ready, forPerson()), request, id), entry: { ...entry, ...went }, alone };
}

/** Gives what an approved request asked for. */
function give(center: Plain, r: Plain, id: string): Plain {
    const { User, Part, From } = r;
    const To = r.To ?? null;
    switch (r.Want) {
        case 'hold':
            return set(center, 'positions', (p) => p.Id === r.Position, (p) => ({
                Holders: [...(Array.isArray(p.Holders) ? p.Holders : []), { User, From, To }]
            }));
        case 'letIn':
            return add(center, 'letIns', { Id: id, User, Part, From, To });
        case 'super':
            return set(center, 'users', (u) => u.Id === User, () => ({ Super: true }));
        default:
            return set(center, 'parts', (p) => p.Id === Part, () => ({ Under: r.Under }));
    }
}

function withdraw({ center, change, by }: Asking): Outcome {
    const request = onlyEntry(records(center.requests), change.request);
    if (request?.AskedBy !== by) return 'gone';
    return { center: takeOut(center, 'requests', (r) => r === request), entry: { What: 'withdrew', ...pick(request, REQUEST_FIELDS) } };
}

function end(a: Asking): Outcome {
    const { center, change } = a;
    const { position, user, letIn } = change;
    if (a.ask({ do: 'runAccess' }) !== 'yes') return 'notAllowed';
    if (isBlank(position) === isBlank(letIn)) return 'unreadable';
    if (isBlank(letIn)) {
        const held = onlyEntry(records(center.positions), position);
        const theirs = records(held?.Holders).filter((h) => h.User === user);
        if (!isId(user) || theirs.length === 0) return 'gone';
        const Times = theirs.map((h) => asItWas(h, ['From', 'To']));
        return { center: takeOutHolders(center, (x) => x === user, (p) => p === held), entry: { What: 'ended', Position: position, User: user, Times } };
    }
    const ended = onlyEntry(records(center.letIns), letIn);
    if (!ended) return 'gone';
    return { center: takeOut(center, 'letIns', (l) => l === ended), entry: { What: 'ended', ...letInAsItWas(ended) } };
}

/** A warning when someone who was a super admin, or might have been, went and one person is left. */
function warning(before: Plain, after: Plain, person: unknown): Warn {
    if (!records(before.users).some((u) => u.Person === person && mightBeSuper(u))) return null;
    const users = records(after.users);
    const left = new Set(users.filter((u) => isSuper(userWhoCounts(users, u.Id))).map((u) => u.Person));
    return left.size === 1 ? 'oneSuperAdmin' : null;
}

function remove(a: Asking): Outcome {
    const { center, change, me } = a;
    const person = personOf(center, change.user);
    if (a.ask({ do: 'remove', user: change.user }) !== 'yes') {
        if (!isSuper(me)) return 'notAllowed';
        return person === undefined ? 'gone' : 'lastSuperAdmin';
    }
    const signIns = signInsOf(center, person);
    const isTheirs = (x: unknown): boolean => signIns.has(x);
    const removed = set(center, 'users', (u) => u.Person === person, () => ({ Super: false, Removed: true }));
    const { left, went } = takeAway(removed, isTheirs, (r) => isTheirs(r.AskedBy) || isTheirs(r.User) || isTheirs(r.SameAs));
    return { center: left, entry: { What: 'removed', User: change.user, ...went }, warn: warning(center, left, person) };
}

/**
 * Takes someone's name out: only someone removed by every sign-in they have, whose name isn't out already. One known again since, by a new sign-in
 * that wasn't let in, can be taken out again. The entry says whose it was too, so an older copy that doesn't have this sign-in yet still knows them.
 */
function eraseName(a: Asking): Outcome {
    const { center, change, now } = a;
    if (a.ask({ do: 'erase' }) !== 'yes') return 'notAllowed';
    const person = removedPersonOf(center, change.user);
    const theirs = records(center.users).filter((u) => u.Person === person);
    if (person === undefined || !theirs.every((u) => u.Removed === true)) return 'gone';
    const isKnown = (u: Plain): boolean => isId(u.Id) && records(now.known).some((k) => k.Id === u.Id);
    if (theirs.every((u) => u.Erased === true && !isKnown(u))) return 'already';
    return { center: set(center, 'users', (u) => u.Person === person, () => ({ Erased: true })), entry: { What: 'erasedName', User: change.user, Person: person } };
}

function stepDown(a: Asking): Outcome {
    const { center, me } = a;
    if (a.ask({ do: 'stepDown' }) !== 'yes') return isSuper(me) ? 'lastSuperAdmin' : 'notAllowed';
    const signIns = signInsOf(center, me.Person);
    const after = set(center, 'users', (u) => u.Person === me.Person, () => ({ Super: false }));
    const isTheirs = (r: Plain): boolean => signIns.has(r.AskedBy) || signIns.has(r.User) || signIns.has(r.SameAs);
    // What they hold and are let in to stays theirs.
    const { left, went } = takeAway(after, () => false, (r) => r.Want === 'super' && isTheirs(r));
    return { center: left, entry: { What: 'steppedDown', ...went }, warn: warning(center, left, me.Person) };
}

function addPosition(a: Asking): Outcome {
    const { center, change, now, id } = a;
    const { part, title } = change;
    if (a.ask({ do: 'runAccess' }) !== 'yes') return 'notAllowed';
    if (!onlyEntry(records(center.parts), part)) return 'gone';
    if (typeof title !== 'string' || title.length > 80 || !/[^ \t\n\r]/.test(title)) return 'unreadable';
    if (now.titleNames === true) return 'namesSomeone';
    return {
        center: add(center, 'positions', { Id: id, Part: part, Title: title, Holders: [] }),
        entry: { What: 'addedPosition', Position: id, Part: part, Title: title }
    };
}

/** An entry of the access record, as far as it is read here. */
type Entry = Plain & { What?: unknown; WayBack?: unknown };
/** What someone who runs the account did there, that every super admin is shown until one of them has seen it. */
const isToSee = (e: Entry): boolean => e.What === 'putBack' || e.What === 'triedToName' || (e.What === 'named' && e.WayBack === true);
/** The places in the access record of what waits to be seen: all of it since a super admin last said they had. */
export function toSee(record: unknown): number[] {
    const entries: Entry[] = Array.isArray(record) ? record.map((e: unknown) => (isRecord(e) ? e : {})) : [];
    const last = entries.map((e) => e.What).lastIndexOf('seen');
    return entries.flatMap((e, i) => (i > last && isToSee(e) ? [i] : []));
}

/**
 * Whether any of what waits to be seen named this super admin or was done by them, by any sign-in of theirs, while there is another whom none of
 * it is about: they may not put away the word of it themselves. When every super admin is one it is about, any of them may, or nobody ever could.
 * Asked of the records as they are stored, so one whose sign-in is turned off for now is still another.
 */
export function isToSeeAbout(center: unknown, by: unknown): boolean {
    if (!isRecord(center)) return false;
    const users = records(center.users);
    const entries = Array.isArray(center.record) ? center.record : [];
    const named = new Set<unknown>(toSee(entries).flatMap((i) => [entries[i].User, entries[i].By]));
    const about = new Set(users.filter((u) => isId(u.Id) && named.has(u.Id)).map((u) => u.Person));
    const supers = users.filter((u) => isSuper(userWhoCounts(users, u.Id)));
    return supers.some((u) => u.Id === by && about.has(u.Person)) && supers.some((u) => !about.has(u.Person));
}

/**
 * Gives and takes nothing. `now.toSee`, the door's to say, is the newest place that waits: what came since isn't seen by saying so of what was there before.
 * `now.aboutYou` is the door's too (isToSeeAbout).
 */
function seen(a: Asking): Outcome {
    const { center, change, now } = a;
    if (a.ask({ do: 'runAccess' }) !== 'yes') return 'notAllowed';
    if (typeof now.toSee !== 'number' || change.to !== now.toSee) return 'gone';
    if (now.aboutYou === true) return 'aboutYou';
    return { center, entry: { What: 'seen' } };
}

const CHANGES = new Map<unknown, (a: Asking) => Outcome>([
    ['ask', ask],
    ['decide', decide],
    ['withdraw', withdraw],
    ['end', end],
    ['remove', remove],
    ['eraseName', eraseName],
    ['stepDown', stepDown],
    ['addPosition', addPosition],
    ['seen', seen]
]);

/** Whether the moment and the center's lists can be read, and its new id is nobody's yet. */
function isReadable(center: Plain, { at, id }: Plain): boolean {
    if (typeof at !== 'string' || !isId(id)) return false;
    if ([...LISTS_WITH_IDS, 'record' as const].some((list) => !isBlank(center[list]) && !Array.isArray(center[list]))) return false;
    return !LISTS_WITH_IDS.some((list) => records(center[list]).some((e) => e.Id === id)) && !records(center.users).some((u) => u.Person === id);
}

function outcome(center: unknown, by: unknown, change: unknown, now: unknown): Outcome {
    if (!isRecord(center) || !isRecord(change) || !isRecord(now)) return 'unreadable';
    const { day, id } = now;
    if (!isDate(day) || !isId(id) || !isReadable(center, now)) return 'unreadable';
    const make = CHANGES.get(change.do);
    if (!make) return 'unreadable';
    const me = userWhoCounts(records(center.users), by);
    if (!me || !isId(by)) return 'notAUser';
    return make({ center, by, me, change, now, day, id, ask: (action) => may(center, by, action, day) });
}

export function change(center: unknown, by: unknown, asked: unknown, now: unknown): Changed {
    try {
        const done = outcome(center, by, asked, now);
        if (typeof done === 'string') return { ok: false, why: done };
        const at = isRecord(now) ? now.at : undefined;
        return { ok: true, center: add(done.center, 'record', { At: at, By: by, ...done.entry }), alone: done.alone ?? false, warn: done.warn ?? null };
    } catch {
        return { ok: false, why: 'unreadable' };
    }
}

/**
 * The way back in (docs/engineering/access-move.md): `user` is a super admin. Whether that may be is whoever calls this to have settled;
 * here is only what it does. Someone in `users` keeps what they have. Someone new, or removed before, comes with nothing: whatever was
 * left in their name goes first, and is said. `now`: { at, id, account }, and `by`, the user who ran it, where that is known.
 */
export function nameSuper(center: unknown, user: unknown, now: unknown): { ok: true; center: Plain } | { ok: false; why: Why } {
    const no = (why: Why): { ok: false; why: Why } => ({ ok: false, why });
    try {
        if (!isRecord(center) || !isRecord(now) || !isReadable(center, now)) return no('unreadable');
        const here = userWhoCounts(records(center.users), user);
        const removed = removedPersonOf(center, user);
        const isNew = isId(user) && !isInUsers(center, user);
        if (!here && !removed && !isNew) return no('unknownPerson');
        if (isSuper(here)) return no('already');
        const isTheirs = (x: unknown): boolean => x === user;
        const plain = { Super: true, Removed: false };
        const { left, went } = here ? { left: center, went: {} } : takeAway(center, isTheirs, (r) => isTheirs(r.AskedBy));
        const users = isNew
            ? add(left, 'users', { Id: user, Person: now.id, ...plain })
            : set(left, 'users', (u) => isTheirs(u.Id), () => (here ? { Super: true } : plain));
        const entry = {
            At: now.at, ...(isBlank(now.by) ? {} : { By: now.by }), What: 'named', User: user, Account: now.account, WayBack: true,
            ...(isNew ? { NewPerson: true } : {}), ...(removed ? { Back: true } : {}), ...went
        };
        return { ok: true, center: add(removed ? nameBack(users, removed) : users, 'record', entry) };
    } catch {
        return no('unreadable');
    }
}
