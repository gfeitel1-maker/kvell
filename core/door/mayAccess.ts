/**
 * The access question (docs/engineering/access-question.md): who may do what once a center has several
 * departments. may(center, user, action, day) answers 'no', 'yes', or 'alone' (a yes kept in the access record
 * as "one super admin"). It never throws: anything it can't read is a no. Rust (core/engine/access) and Apex
 * (KvellMay) answer it too, all three held to core/door/cases/staticresources/KvellAccessCases.json.
 *
 * Nothing asks it yet: who opens a location is still decided as memoryDoor.js does (ACCESS-42 to ACCESS-47).
 * Ids are only ever looked up by comparing them, never as an object's keys, so one such as "constructor"
 * is an id like any other.
 */

export type Answer = 'no' | 'yes' | 'alone';

/** The fields read, of every kind of record and of an action. None is trusted to be what its name says. */
type Field =
    | 'parts' | 'users' | 'positions' | 'letIns'
    | 'Id' | 'Under' | 'Person' | 'Super' | 'Removed' | 'Part' | 'Holders' | 'User' | 'From' | 'To'
    | 'do' | 'part' | 'askedBy' | 'forPerson' | 'user';
type Plain = Partial<Record<Field, unknown>>;

const isRecord = (x: unknown): x is Plain => typeof x === 'object' && x !== null && !Array.isArray(x);
const isId = (x: unknown): x is string => typeof x === 'string' && x !== '';
const isBlank = (x: unknown): boolean => x === null || x === undefined;

/** A list of records: one that is missing or isn't a list is empty, an entry that isn't a record is skipped. */
const records = (x: unknown): Plain[] => (Array.isArray(x) ? x.filter(isRecord) : []);

/** A real date, "YYYY-MM-DD". */
function isDate(x: unknown): x is string {
    if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
    const time = Date.parse(`${x}T00:00:00Z`);
    return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === x;
}

/** Whether a holder or a let-in runs that day: From to To, both included. */
function runs(entry: Plain, day: string): boolean {
    const { From, To } = entry;
    return isDate(From) && From <= day && (isBlank(To) || (isDate(To) && day <= To));
}

function answer(center: unknown, user: unknown, action: unknown, day: unknown): Answer {
    if (!isRecord(center) || !isRecord(action) || !isDate(day)) return 'no';
    const parts = records(center.parts);
    const users = records(center.users);
    const positions = records(center.positions);
    const letIns = records(center.letIns);

    /** The user's own entry, when they count. */
    const counting = (id: unknown): Plain | undefined => {
        if (!isId(id)) return undefined;
        const [entry, another] = users.filter((u) => u.Id === id);
        const counts = entry && !another && isId(entry.Person) && (entry.Removed === false || isBlank(entry.Removed));
        return counts ? entry : undefined;
    };
    const me = counting(user);
    if (!me) return 'no';

    const isSuper = (u: Plain | undefined): boolean => u?.Super === true;
    const onlySuper = isSuper(me) && !users.some((u) => (u.Removed === false || isBlank(u.Removed)) && isSuper(u) && u.Person !== me.Person);
    /** The last super admin, by sign-in: no other user who counts is one. */
    const lastSuper = (target: Plain): boolean => isSuper(target) && !users.some((u) => u.Id !== target.Id && isSuper(counting(u.Id)));

    const inPartsOnce = (id: unknown): Plain | undefined => {
        if (!isId(id)) return undefined;
        const [part, another] = parts.filter((p) => p.Id === id);
        return another ? undefined : part;
    };
    /** The ids of a part and what it is under; null when the chain is broken. */
    const chain = (id: unknown): Set<unknown> | null => {
        const seen = new Set<unknown>();
        for (let next = id; !seen.has(next); ) {
            const part = inPartsOnce(next);
            if (!part) return null;
            seen.add(next);
            if (isBlank(part.Under)) return seen;
            next = part.Under;
        }
        return null;
    };
    const holds = (id: unknown, onChain: Set<unknown>): boolean =>
        positions.some((p) => onChain.has(p.Part) && records(p.Holders).some((h) => h.User === id && runs(h, day)));
    const inCharge = (part: unknown): boolean => {
        const onChain = chain(part);
        return onChain !== null && holds(user, onChain);
    };
    const mayOpen = (part: unknown): boolean => {
        const onChain = chain(part);
        return onChain !== null && (holds(user, onChain) || letIns.some((l) => l.User === user && onChain.has(l.Part) && runs(l, day)));
    };
    const yes = (may: boolean): Answer => (may ? 'yes' : 'no');

    switch (action.do) {
        case 'open':
            return yes(mayOpen(action.part));
        case 'name':
            return yes(mayOpen(action.part) || (isSuper(me) && inPartsOnce(action.part) !== undefined));
        case 'ask': {
            if (inCharge(action.part)) return 'yes';
            const onChain = chain(action.part);
            if (onChain === null || !isSuper(me)) return 'no';
            return yes(onlySuper || !users.some((u) => counting(u.Id) && holds(u.Id, onChain)));
        }
        case 'decide': {
            const asker = counting(action.askedBy);
            if (!isSuper(me) || !asker || !isId(action.forPerson)) return 'no';
            if (asker.Person !== me.Person && action.forPerson !== me.Person) return 'yes';
            return onlySuper ? 'alone' : 'no';
        }
        case 'runAccess':
        case 'erase':
            return yes(isSuper(me));
        case 'remove': {
            const target = counting(action.user);
            return yes(isSuper(me) && target !== undefined && !lastSuper(target));
        }
        case 'stepDown': {
            const target = counting(action.user);
            return yes(isSuper(me) && target !== undefined && isSuper(target) && !lastSuper(target));
        }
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
