/**
 * The access question (docs/engineering/access-question.md): who may do what once a center has several
 * departments. may(center, user, action, day) answers 'no', 'yes', or 'alone' (a yes kept in the access record
 * as "one super admin"). It never throws: anything it can't read is a no. Rust (core/engine/access) and Apex
 * (KvellMay) answer it too, all three held to core/door/cases/staticresources/KvellAccessCases.json.
 *
 * The doors ask it only in a center moved over (docs/engineering/access-door.md). None is yet; any other goes by ACCESS-42 to ACCESS-47.
 * Ids are only ever looked up by comparing them, never as an object's keys, so one such as "constructor"
 * is an id like any other.
 */

export type Answer = 'no' | 'yes' | 'alone';

/** The fields read, of every kind of record, of an action, and (from 'requests' on) of a change (changeAccess.ts). None is trusted to be what its name says. */
type Field =
    | 'parts' | 'users' | 'positions' | 'letIns'
    | 'Id' | 'Under' | 'Person' | 'Super' | 'Removed' | 'Erased' | 'Part' | 'Holders' | 'User' | 'From' | 'To'
    | 'do' | 'part' | 'askedBy' | 'forPerson' | 'user'
    | 'requests' | 'Want' | 'Position' | 'SameAs' | 'AskedBy' | 'AskedAt' | 'record'
    | 'day' | 'at' | 'id' | 'known' | 'titleNames' | 'toSee' | 'aboutYou' | 'by' | 'account'
    | 'want' | 'position' | 'under' | 'sameAs' | 'from' | 'to' | 'request' | 'yes' | 'letIn' | 'title';
export type Plain = Partial<Record<Field, unknown>>;

export const isRecord = (x: unknown): x is Plain => typeof x === 'object' && x !== null && !Array.isArray(x);
export const isId = (x: unknown): x is string => typeof x === 'string' && x !== '';
export const isBlank = (x: unknown): boolean => x === null || x === undefined;

/** A list of records: one that is missing or isn't a list is empty, an entry that isn't a record is skipped. */
export const records = (x: unknown): Plain[] => (Array.isArray(x) ? x.filter(isRecord) : []);

/** A real date, "YYYY-MM-DD". */
export function isDate(x: unknown): x is string {
    if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
    const time = Date.parse(`${x}T00:00:00Z`);
    return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === x;
}

/** Whether a holder or a let-in runs that day: From to To, both included. */
function runs(entry: Plain, day: string): boolean {
    const { From, To } = entry;
    return isDate(From) && From <= day && (isBlank(To) || (isDate(To) && day <= To));
}

/** The one entry with this id: none when it isn't an id, or when no entry or several hold it. */
export function onlyEntry(list: Plain[], id: unknown): Plain | undefined {
    if (!isId(id)) return undefined;
    const [entry, another] = list.filter((e) => e.Id === id);
    return another ? undefined : entry;
}

/** The user's own entry, when they count. */
export function userWhoCounts(users: Plain[], id: unknown): Plain | undefined {
    const entry = onlyEntry(users, id);
    return entry && isId(entry.Person) && (entry.Removed === false || isBlank(entry.Removed)) ? entry : undefined;
}

export const isSuper = (u: Plain | undefined): boolean => u?.Super === true;
/** An entry that could be a super admin's, read with every doubt, so doubt never lets anyone decide alone. */
export const mightBeSuper = (u: Plain): boolean => u.Removed !== true && u.Super !== false && !isBlank(u.Super);

/** The ids of a part and what it is under; null when the chain is broken. */
export function chainOf(parts: Plain[], id: unknown): Set<unknown> | null {
    const seen = new Set<unknown>();
    for (let next = id; !seen.has(next); ) {
        const part = onlyEntry(parts, next);
        if (!part) return null;
        seen.add(next);
        if (isBlank(part.Under)) return seen;
        next = part.Under;
    }
    return null;
}

function answer(center: unknown, user: unknown, action: unknown, day: unknown): Answer {
    if (!isRecord(center) || !isRecord(action) || !isDate(day)) return 'no';
    const parts = records(center.parts);
    const users = records(center.users);
    /** The positions that count: an id no other entry holds. */
    const positions = records(center.positions).filter((p, i, all) => isId(p.Id) && !all.some((other, j) => j !== i && other.Id === p.Id));
    const letIns = records(center.letIns);

    const counting = (id: unknown): Plain | undefined => userWhoCounts(users, id);
    const me = counting(user);
    if (!me) return 'no';

    /** For a super admin: nobody else might be one, counted by person. */
    const onlySuper = (u: Plain): boolean => !users.some((other) => mightBeSuper(other) && other.Person !== u.Person);
    /** Whether someone else, by person, is a super admin who counts. */
    const superBesides = (u: Plain): boolean =>
        users.some((other) => {
            const entry = counting(other.Id);
            return isSuper(entry) && entry?.Person !== u.Person;
        });

    const chain = (id: unknown): Set<unknown> | null => chainOf(parts, id);
    const holds = (id: unknown, onChain: Set<unknown>): boolean =>
        positions.some((p) => onChain.has(p.Part) && records(p.Holders).some((h) => h.User === id && runs(h, day)));
    const mayOpen = (part: unknown): boolean => {
        const onChain = chain(part);
        return onChain !== null && (holds(user, onChain) || letIns.some((l) => l.User === user && onChain.has(l.Part) && runs(l, day)));
    };
    const mayAsk = (u: Plain, part: unknown): boolean => {
        const onChain = chain(part);
        if (onChain === null) return false;
        if (holds(u.Id, onChain)) return true;
        return isSuper(u) && (onlySuper(u) || !users.some((other) => counting(other.Id) && holds(other.Id, onChain)));
    };
    /** mayStillAsk is the asking itself, answered for the asker as things are now. */
    const decide = (mayStillAsk: (asker: Plain) => boolean): Answer => {
        const asker = counting(action.askedBy);
        if (!isSuper(me) || !asker || !isId(action.forPerson) || !mayStillAsk(asker)) return 'no';
        if (asker.Person !== me.Person && action.forPerson !== me.Person) return 'yes';
        return onlySuper(me) ? 'alone' : 'no';
    };
    const yes = (may: boolean): Answer => (may ? 'yes' : 'no');

    switch (action.do) {
        case 'open':
            return yes(mayOpen(action.part));
        case 'name':
            return yes(mayOpen(action.part) || (isSuper(me) && onlyEntry(parts, action.part) !== undefined));
        case 'ask':
            return yes(mayAsk(me, action.part));
        case 'decide':
            return decide((asker) => mayAsk(asker, action.part));
        case 'decideSuper':
            return decide(isSuper);
        case 'askSuper':
        case 'runAccess':
        case 'erase':
            return yes(isSuper(me));
        case 'remove': {
            const target = counting(action.user);
            return yes(isSuper(me) && target !== undefined && superBesides(target));
        }
        case 'stepDown':
            return yes(isSuper(me) && superBesides(me));
        default:
            return 'no';
    }
}

export function may(center: unknown, user: unknown, action: unknown, day: unknown): Answer {
    try {
        return answer(center, user, action, day);
    } catch {
        return 'no';
    }
}
