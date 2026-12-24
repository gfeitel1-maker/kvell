/**
 * Working out a center's move to People and access (docs/engineering/access-move.md, "What the move is given, and
 * what it answers"). move(facts, answers, now) says what must still be answered, the access records the center would
 * have, and who opens each location today and after, with why for every difference. It reads and saves nothing,
 * alters nothing it is given and never throws: what it can't read is "unreadable". Rust (core/engine/access) and Apex
 * (KvellMayMove) answer it too, all three held to core/door/cases/staticresources/KvellAccessMoveCases.json.
 *
 * Nothing calls it yet. Who opens a location after the move is asked of may() on the very records that would be
 * saved, and why someone no longer does is worked out from the facts and the answers alone, so a mistake in making
 * the records shows as a difference nobody can explain, and stops the move.
 * As in mayAccess.ts, an id is never an object's key.
 */
import { isDate, isId, isRecord, may } from './mayAccess.ts';

type Reason = 'old' | 'owns' | 'everyone' | 'chosen' | 'salesforce' | 'look';
type Uses = 'yes' | 'unknown' | 'otherSet' | 'no';
type As = 'inCharge' | 'letIn' | 'leaveOut';
type After = 'inCharge' | 'above' | 'letIn';
type Why = 'leftOut' | 'notSuper' | 'noName' | 'gain';
/** What can be asked, in the order it is. */
const WHATS = ['keep', 'place', 'super', 'nameSuper', 'one', 'same', 'gain', 'zone', 'name', 'title', 'location', 'comeIn'] as const;
type What = (typeof WHATS)[number];

export interface Ask { What: What; User?: string; Location?: string | null; Users?: [string, string] }
interface Holder { User: string; From: string; To: null }
interface Position { Id: string; Part: string; Title: string; Holders: Holder[] }
interface LetIn { Id: string; User: string; Part: string; From: string; To: null }
interface User { Id: string; Person: string; Super: boolean; Removed: false }
type Part = { Id: string; Name: string | null; Under: null } | { Id: string; Under: string };
interface Center { zone: string | null; parts: Part[]; users: User[]; positions: Position[]; letIns: LetIn[]; leftOut: string[] }
interface Open { User: string; Location: string; Today: Reason[]; After: After | null; Why?: Why | null }
interface LeftOut { User: string; Parts: string[]; Why: Why }
interface MovedEntry { At: string; By: string; What: 'moved'; Parts?: Part[]; Users?: User[]; Positions?: Position[]; LetIns?: LetIn[]; LeftOut?: LeftOut[] }
interface NamedEntry { At: string; By: string; What: 'named'; User: string; Account: string }
export interface Move {
    Stop: 'unexplained' | null;
    Ask: Ask[];
    Center: Center;
    Entries: (MovedEntry | NamedEntry)[];
    Opens: Open[];
    NotOver: { User: string; Why: 'off' | 'noName'; Locations: string[] }[];
    Nobody: string[];
}
export type Moved = Move | { Stop: 'unreadable' };

const REASONS: readonly Reason[] = ['old', 'owns', 'everyone', 'chosen'];
const USES: readonly Uses[] = ['yes', 'unknown', 'otherSet', 'no'];
const WHOLE_CENTER = 'Whole center';
const DEPARTMENT_ADMIN = 'Department admin';
/** The longest title a position may have, and name the top part may be given, in UTF-16 units. */
const LONGEST = 80;
/** The most one `moved` entry holds, so it fits where Salesforce keeps one: every part, user, position, holder, let-in and location lost counts one. */
const MOST_IN_ENTRY = 400;

// ---- Reading what it is given.

interface Person { id: string; name: string | null; email: string | null; uses: Uses; old: boolean; asked: boolean; cameIn: boolean }
interface Place { id: string | null; name: string | null; zone: string | null }
interface Given {
    places: Place[];
    /** The ids of the locations that have one, in order. */
    locations: string[];
    people: Person[];
    /** Why each person opens each location today; nothing for one they don't. */
    today: Pairs<Reason[]>;
    /** What still names each person who can't use Kvell; null for the old permission. */
    unusable: Pairs<true>;
    keep: Map<string, boolean>;
    supers: Map<string, boolean>;
    as: Pairs<As>;
    gains: Pairs<true>;
    titles: Map<string | null, string>;
    same: { users: [string, string]; yes: boolean }[];
    one: boolean;
    zone: string | null;
    name: string | null;
    day: string;
    at: string;
    id: string;
    by: string;
    account: string;
}

/** What can't be read ends it here: move answers "unreadable". */
function must(so: boolean): asserts so {
    if (!so) throw new Error('unreadable');
}

/** One thing kept for each pair of a person and a location, none twice. */
class Pairs<T> {
    readonly held = new Map<string, Map<string | null, T>>();
    add(user: string, location: string | null, thing: T): void {
        let theirs = this.held.get(user);
        if (!theirs) this.held.set(user, (theirs = new Map()));
        addOnce(theirs, location, thing);
    }
    get(user: string, location: string | null): T | undefined {
        return this.held.get(user)?.get(location);
    }
}
function addOnce<K, T>(to: Map<K, T>, key: K, thing: T): void {
    must(!to.has(key));
    to.set(key, thing);
}

/** The fields read here. None is trusted to be what its name says. */
type Fields = Partial<Record<
    | 'Locations' | 'People' | 'Opens' | 'Unusable' | 'Shares' | 'Keep' | 'Places' | 'Supers' | 'One' | 'Same' | 'Gains' | 'Zone' | 'Name' | 'Titles'
    | 'Id' | 'Email' | 'Uses' | 'Through' | 'Old' | 'Mail' | 'Runner' | 'CameIn' | 'Changed' | 'User' | 'Location' | 'How' | 'To' | 'Yes' | 'As' | 'Users' | 'Title'
    | 'day' | 'at' | 'id' | 'by' | 'account', unknown>>;
function recordsIn(list: unknown): Fields[] {
    must(Array.isArray(list));
    return list.map((entry: unknown) => {
        must(isRecord(entry));
        return entry as Fields;
    });
}
/** A list of answers: none when it isn't there. */
const answersIn = (list: unknown): Fields[] => (list === null || list === undefined ? [] : recordsIn(list));
function idIn(x: unknown): string {
    must(isId(x));
    return x;
}
function textOrNull(x: unknown): string | null {
    must(x === null || x === undefined || typeof x === 'string');
    return x ?? null;
}
function trueOrFalse(x: unknown): boolean {
    must(typeof x === 'boolean');
    return x;
}
function oneOf<T extends string>(x: unknown, of: readonly T[]): T {
    const found = of.find((one) => one === x);
    must(found !== undefined);
    return found;
}
/** Something in it besides spaces, tabs and line breaks. */
const says = (text: string | null): text is string => text !== null && /[^ \t\n\r]/.test(text);

/** Every reason that is so, in order; or one of Salesforce's own alone. */
function reasonsIn(how: unknown): Reason[] {
    must(Array.isArray(how) && how.length > 0);
    if (how.length === 1 && (how[0] === 'salesforce' || how[0] === 'look')) return [how[0]];
    const places = how.map((reason) => REASONS.indexOf(reason as Reason));
    must(places.every((place, i) => place > (i === 0 ? -1 : places[i - 1]!)));
    return [...(how as Reason[])];
}

function read(facts: unknown, answers: unknown, now: unknown): Given {
    must(isRecord(facts) && isRecord(answers) && isRecord(now));
    const f = facts as Fields;
    const a = answers as Fields;
    const n = now as Fields;
    must(isDate(n.day) && typeof n.at === 'string');
    const id = idIn(n.id);

    const places = recordsIn(f.Locations).map((l): Place => ({ id: textOrNull(l.Id) || null, name: textOrNull(l.Name), zone: textOrNull(l.Zone) || null }));
    const locations = places.flatMap((l) => (l.id === null ? [] : [l.id]));
    const people = recordsIn(f.People).map((p): Person => {
        must(Array.isArray(p.Through) && p.Through.every((set) => typeof set === 'string'));
        textOrNull(p.Changed);
        const [old, mail, runner, cameIn] = [p.Old, p.Mail, p.Runner, p.CameIn].map(trueOrFalse);
        const name = textOrNull(p.Name);
        return { id: idIn(p.Id), name: says(name) ? name : null, email: textOrNull(p.Email) || null, uses: oneOf(p.Uses, USES), old: old!, asked: mail! || runner!, cameIn: cameIn! };
    });
    const place = new Set(locations);
    const person = new Map(people.map((p) => [p.id, p]));
    must(place.size === locations.length && person.size === people.length);
    // The ids made here are now.id, then -1, -2 and so on.
    must(![...place, ...person.keys()].some((held) => held === id || held.startsWith(`${id}-`)));

    const today = new Pairs<Reason[]>();
    for (const o of recordsIn(f.Opens)) {
        const who = person.get(idIn(o.User));
        must(who !== undefined && who.uses !== 'no' && place.has(idIn(o.Location)));
        today.add(who.id, idIn(o.Location), reasonsIn(o.How));
    }
    const unusable = new Pairs<true>();
    for (const u of recordsIn(f.Unusable)) {
        const where = textOrNull(u.Location);
        const who = person.get(idIn(u.User));
        must(who !== undefined && who.uses === 'no' && (where === null || place.has(where)));
        unusable.add(who.id, where, true);
    }
    for (const s of recordsIn(f.Shares)) must(isId(s.Id) && place.has(idIn(s.Location)) && typeof s.To === 'string');

    const keep = new Map<string, boolean>();
    for (const k of answersIn(a.Keep)) addOnce(keep, idIn(k.User), trueOrFalse(k.Yes));
    const supers = new Map<string, boolean>();
    for (const s of answersIn(a.Supers)) addOnce(supers, idIn(s.User), trueOrFalse(s.Yes));
    const as = new Pairs<As>();
    for (const p of answersIn(a.Places)) as.add(idIn(p.User), idIn(p.Location), oneOf(p.As, ['inCharge', 'letIn', 'leaveOut']));
    const gains = new Pairs<true>();
    for (const g of answersIn(a.Gains)) gains.add(idIn(g.User), idIn(g.Location), true);
    const titles = new Map<string | null, string>();
    for (const t of answersIn(a.Titles)) {
        const where = textOrNull(t.Location);
        must(typeof t.Title === 'string' && where !== '');
        addOnce(titles, where, t.Title);
    }
    const said = new Pairs<true>();
    const same = answersIn(a.Same).map((s) => {
        must(Array.isArray(s.Users) && s.Users.length === 2);
        const users: [string, string] = [idIn(s.Users[0]), idIn(s.Users[1])];
        must(users[0] !== users[1] && !said.get(users[1], users[0]));
        said.add(users[0], users[1], true);
        return { users, yes: trueOrFalse(s.Yes) };
    });
    must(a.One === null || a.One === undefined || typeof a.One === 'boolean');
    return {
        places, locations, people, today, unusable, keep, supers, as, gains, titles, same,
        one: a.One === true, zone: textOrNull(a.Zone) || null, name: textOrNull(a.Name),
        day: n.day, at: n.at, id, by: idIn(n.by), account: oneOf(n.account, ['salesforce', 'cloudflare'])
    };
}

// ---- Titles.

const SPACES = '\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000';
const isWordy = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}\p{M}]/u.test(c);
const isApostrophe = (c: string | undefined): boolean => c === "'" || c === '\u2018' || c === '\u2019';

/**
 * Whether text holds a full name (of two words or more), as an erasure looks for one (HIST-30): whole, with any spaces between its words, any
 * apostrophe and capitals aside. When the check for adding a position is here too (memoryDoor's namesSomeone), the two should be that one.
 */
function namesSomeone(text: string, name: string): boolean {
    const spaces = `[${SPACES}]+`;
    const words = name.split(new RegExp(spaces)).filter(Boolean);
    if (words.length < 2) return false;
    const written = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['\u2018\u2019]/g, "['\u2018\u2019]"));
    const pattern = new RegExp(written.join(spaces), 'giu');
    for (let found = pattern.exec(text); found; found = pattern.exec(text)) {
        if (isWhole([...text.slice(0, found.index)], [...text.slice(pattern.lastIndex)])) return true;
        // A whole one may start inside one that wasn't.
        pattern.lastIndex = found.index + (text.codePointAt(found.index)! > 0xffff ? 2 : 1);
    }
    return false;
}
/** Whether what is before and after a name leaves it whole. */
function isWhole(before: string[], after: string[]): boolean {
    if (isWordy(before.at(-1)) || before.at(-1) === '-' || isWordy(after[0]) || after[0] === '-') return false;
    if (isApostrophe(before.at(-1)) && isWordy(before.at(-2))) return false;
    if (!isApostrophe(after[0]) || !isWordy(after[1])) return true;
    return (after[1] === 's' || after[1] === 'S') && !isWordy(after[2]) && after[2] !== '-';
}

// ---- What is decided about each person.

/** Can be brought over: has a name, and can use Kvell with Kvell Admin, or as far as can be known. */
const isAble = (p: Person): boolean => p.name !== null && (p.uses === 'yes' || p.uses === 'unknown');
const opensToday = (given: Given, p: Person): boolean => given.today.held.has(p.id);
/** Only Salesforce lets them open or look at it. */
const isSalesforces = (how: Reason[] | undefined): boolean => how?.[0] === 'salesforce' || how?.[0] === 'look';

interface Decided {
    person: Person;
    /** What must still be answered about them: until it is, they are in none of the records. */
    asks: Ask[];
    /** A holder of the old permission confirmed as a super admin, and so in charge of the whole center. */
    confirmed: boolean;
    places: Map<string, 'inCharge' | 'letIn'>;
}

function decide(given: Given, person: Person): Decided {
    const { id: User, uses } = person;
    const decided: Decided = { person, asks: [], confirmed: false, places: new Map() };
    if (person.name === null || uses === 'no') return decided;
    const keep = given.keep.get(User);
    if (keep === false) return decided;
    if (uses === 'otherSet' || (keep === undefined && (uses === 'unknown' || (person.asked && opensToday(given, person))))) {
        decided.asks.push({ What: 'keep', User });
        return decided;
    }
    if (person.old) {
        const yes = given.supers.get(User);
        if (yes === undefined) decided.asks.push({ What: 'super', User });
        decided.confirmed = yes === true;
        if (yes !== false) return decided;
    }
    for (const Location of given.locations) {
        const how = given.today.get(User, Location);
        // What opens it to them besides the old permission.
        const other = how?.find((reason) => reason !== 'old');
        const said = given.as.get(User, Location);
        if (other === undefined) continue;
        if (!isSalesforces(how)) decided.places.set(Location, said === 'inCharge' || said === 'letIn' ? said : other === 'chosen' ? 'letIn' : 'inCharge');
        else if (said === 'letIn') decided.places.set(Location, said);
        else if (said !== 'leaveOut') decided.asks.push({ What: 'place', User, Location });
    }
    return decided;
}

/** Why someone with nothing left to answer, who opens a location today, won't: from the facts and the answers alone; null when nothing given says. */
function whyLost(given: Given, p: Person, location: string): Why | null {
    const how = given.today.get(p.id, location);
    if (p.name === null) return 'noName';
    if (given.keep.get(p.id) === false) return 'leftOut';
    if (isSalesforces(how) && given.as.get(p.id, location) === 'leaveOut') return 'leftOut';
    return isAble(p) && p.old && given.supers.get(p.id) === false && how?.every((reason) => reason === 'old') ? 'notSuper' : null;
}

/** Capitals A to Z aside. */
const plain = (text: string): string => text.replace(/[A-Z]/g, (c) => c.toLowerCase());

/**
 * Who is one person: for everyone, the id of the one who stands for them, the same for all who are one; and each two it must be asked about.
 * What was said is joined over everyone, since two brought over can be one person by way of someone who isn't.
 */
function samePeople(given: Given, over: Decided[]): { stands: Map<string, string>; asks: Ask[] } {
    const { people } = given;
    const stands = new Map(people.map((p) => [p.id, p.id]));
    const saidNo = new Set<string>();
    for (const { users, yes } of given.same) {
        const [a, b] = users.map((user) => stands.get(user));
        if (a === undefined || b === undefined) continue;
        if (yes) stands.forEach((one, id) => { if (one === b) stands.set(id, a); });
        else saidNo.add(JSON.stringify(users)).add(JSON.stringify([users[1], users[0]]));
    }
    const isOver = new Set(over.map((d) => d.person.id));
    const joined = over.map((d) => stands.get(d.person.id));
    /** Those that make two brought over one person. */
    const matters = new Set(joined.filter((one, i) => joined.indexOf(one) !== i));
    const looks = people.map((p) => ({ name: plain(p.name ?? ''), email: p.email === null ? null : plain(p.email) }));
    const asks = people.flatMap(({ id: one }, a) =>
        people.flatMap(({ id: other }, b): Ask[] => {
            if (b <= a) return [];
            const no = saidNo.has(JSON.stringify([one, other]));
            const alike = looks[a]!.name === looks[b]!.name || (looks[a]!.email !== null && looks[a]!.email === looks[b]!.email);
            // Said to be two people, but one by the other answers; or alike, and nothing says.
            const mustAsk = stands.get(one) === stands.get(other) ? no && matters.has(stands.get(one)) : !no && alike && isOver.has(one) && isOver.has(other);
            return mustAsk ? [{ What: 'same', Users: [one, other] }] : [];
        })
    );
    return { stands, asks };
}

// ---- The records and their entries.

/** The `moved` entries: everything in the records, and what was lost, in as many as it takes. */
function movedEntries({ at, by }: Given, center: Center, lost: LeftOut[]): MovedEntry[] {
    const entries: MovedEntry[] = [];
    let entry: MovedEntry;
    let room = 0;
    /** The entry the next thing goes in. */
    const next = (): MovedEntry => {
        if (room === 0) {
            entries.push((entry = { At: at, By: by, What: 'moved' }));
            room = MOST_IN_ENTRY;
        }
        room--;
        return entry;
    };
    for (const part of center.parts) (next().Parts ??= []).push(part);
    for (const user of center.users) (next().Users ??= []).push(user);
    for (const position of center.positions) {
        (next().Positions ??= []).push({ ...position, Holders: [] });
        for (const holder of position.Holders) {
            const into = (next().Positions ??= []);
            // One that goes on in the next entry is named there again.
            if (into.at(-1)?.Id !== position.Id) into.push({ ...position, Holders: [] });
            into.at(-1)!.Holders.push(holder);
        }
    }
    for (const letIn of center.letIns) (next().LetIns ??= []).push(letIn);
    for (const { User, Parts, Why } of lost) {
        let into: LeftOut | undefined;
        for (const part of Parts) {
            const here = (next().LeftOut ??= []);
            if (!into || here.at(-1) !== into) here.push((into = { User, Parts: [], Why }));
            into.Parts.push(part);
        }
    }
    return entries;
}

function worked(given: Given): Move {
    const { places, locations, people, today, day, at, by, id } = given;
    const everyone = people.map((p) => decide(given, p));
    const over = everyone.filter((d) => d.confirmed || (d.asks.length === 0 && d.places.size > 0));
    const waiting = new Set(everyone.filter((d) => d.asks.length > 0).map((d) => d.person.id));
    const asks = everyone.flatMap((d) => d.asks);
    const ask = (What: What, about: Omit<Ask, 'What'> = {}): void => void asks.push({ What, ...about });
    /** Everyone is brought over or isn't. What rests on that is asked only then. */
    const settled = waiting.size === 0;

    // The records, their ids made in this order: the top part, persons, positions, let-ins.
    let made = 0;
    const nextId = (): string => `${id}-${++made}`;
    const { stands, asks: sameAsks } = samePeople(given, over);
    asks.push(...sameAsks);
    const personIds = new Map<string, string>();
    const personOf = (user: string): string => {
        const one = stands.get(user)!;
        if (!personIds.has(one)) personIds.set(one, nextId());
        return personIds.get(one)!;
    };
    const isNamed = settled && !over.some((d) => d.confirmed);
    const isSuper = (d: Decided): boolean => d.confirmed || (isNamed && given.supers.get(d.person.id) === true);
    const users = over.map((d): User => ({ Id: d.person.id, Person: personOf(d.person.id), Super: isSuper(d), Removed: false }));

    const fullNames = people.flatMap((p) => (p.name === null ? [] : [p.name]));
    const canBeTitle = (title: string): boolean => says(title) && title.length <= LONGEST && !fullNames.some((name) => namesSomeone(title, name));
    const positionAt = (location: string | null, otherwise: string, held: (d: Decided) => boolean): Position => {
        const title = given.titles.get(location) ?? otherwise;
        const usable = title === otherwise || canBeTitle(title);
        if (!usable) ask('title', { Location: location });
        return {
            Id: nextId(), Part: location ?? id, Title: usable ? title : otherwise,
            Holders: over.filter(held).map((d) => ({ User: d.person.id, From: day, To: null }))
        };
    };
    const positions = [
        positionAt(null, WHOLE_CENTER, (d) => d.confirmed),
        ...locations.map((location) => positionAt(location, DEPARTMENT_ADMIN, (d) => d.places.get(location) === 'inCharge'))
    ];
    const letIns = locations.flatMap((Part) =>
        over.filter((d) => d.places.get(Part) === 'letIn').map((d): LetIn => ({ Id: nextId(), User: d.person.id, Part, From: day, To: null }))
    );
    const only = places.length === 1 ? places[0]!.name : null;
    const name = given.name === null ? (says(only) ? only : null) : says(given.name) && given.name.length <= LONGEST ? given.name : null;
    if (name === null) ask('name');
    const zones = new Set(places.map((l) => l.zone));
    const zone = (zones.size === 1 ? places[0]!.zone : null) ?? given.zone;
    if (zone === null) ask('zone');
    /** Left out, or left with nothing: they count as nobody new afterwards. */
    const isLeftOut = (d: Decided): boolean =>
        d.asks.length === 0 && !over.includes(d) && d.person.name !== null && d.person.uses !== 'no' && (given.keep.get(d.person.id) === false || opensToday(given, d.person));
    const center: Center = {
        zone,
        parts: [{ Id: id, Name: name, Under: null }, ...locations.map((Id) => ({ Id, Under: id }))],
        users, positions, letIns,
        leftOut: everyone.filter(isLeftOut).map((d) => d.person.id)
    };

    // Who opens what, today and after. How they will is asked as the doors' openers are: without the let-ins, then with every part apart.
    const held = { ...center, letIns: [] };
    const apart = { ...held, parts: center.parts.map(({ Id }) => ({ Id, Under: null })) };
    const opens = (records: unknown, user: string, part: string): boolean => may(records, user, { do: 'open', part }, day) === 'yes';
    const comparison = locations.flatMap((Location) =>
        people.flatMap((p): Open[] => {
            const User = p.id;
            const Today = today.get(User, Location) ?? [];
            const After = !opens(center, User, Location) ? null : opens(apart, User, Location) ? 'inCharge' : opens(held, User, Location) ? 'above' : 'letIn';
            if (Today.length > 0 && After !== null) return [{ User, Location, Today, After }];
            if (After !== null) {
                const yes = given.gains.get(User, Location) === true;
                if (!yes) ask('gain', { User, Location });
                return [{ User, Location, Today, After, Why: yes ? 'gain' : null }];
            }
            return Today.length > 0 ? [{ User, Location, Today, After, Why: waiting.has(User) ? null : whyLost(given, p, Location) }] : [];
        })
    );

    const supers = users.filter((u) => u.Super);
    const cameIn = new Set(people.filter((p) => p.cameIn).map((p) => p.id));
    if (settled && supers.length === 0) ask('nameSuper');
    if (settled && new Set(supers.map((u) => u.Person)).size === 1 && !given.one) ask('one');
    if (settled && supers.length > 0 && !supers.some((u) => cameIn.has(u.Id))) ask('comeIn');
    for (const l of places) if (l.id === null || !says(l.name)) ask('location', { Location: l.id });

    const losses = comparison.filter((o) => o.After === null);
    const lost = people.flatMap((p) =>
        (['leftOut', 'notSuper', 'noName'] as const).flatMap((Why): LeftOut[] => {
            const Parts = losses.filter((o) => o.User === p.id && o.Why === Why).map((o) => o.Location);
            return Parts.length > 0 ? [{ User: p.id, Parts, Why }] : [];
        })
    );
    return {
        Stop: asks.length === 0 && comparison.some((o) => o.Why === null) ? 'unexplained' : null,
        Ask: WHATS.flatMap((what) => asks.filter((a) => a.What === what)),
        Center: center,
        Entries: [...movedEntries(given, center, lost), ...supers.map((u): NamedEntry => ({ At: at, By: by, What: 'named', User: u.Id, Account: given.account }))],
        Opens: comparison,
        NotOver: people.filter((p) => p.uses === 'no' || p.name === null).map((p) => ({
            User: p.id,
            Why: p.uses === 'no' ? 'off' : 'noName',
            Locations: locations.filter((l) => (p.uses === 'no' ? given.unusable.get(p.id, l) : today.get(p.id, l)) !== undefined)
        })),
        Nobody: locations.filter((l) => !people.some((p) => today.get(p.id, l)))
    };
}

export function move(facts: unknown, answers: unknown, now: unknown): Moved {
    try {
        return worked(read(facts, answers, now));
    } catch {
        return { Stop: 'unreadable' };
    }
}
