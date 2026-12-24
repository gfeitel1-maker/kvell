import { PART } from 'c/kvellPart';
import { clock, monthDay } from 'c/kvellDateTime';
import type { DateText, Id } from 'kvell/types';

// ---------- what the door gives (docs/engineering/access-door.md) ----------

/** `erased`: removed, and their name taken out; `removedAt`, when they last were removed, tells them apart. They have a `name` only once they can sign in again */
export type Person = { id: Id, name: string | null, standing: 'user' | 'off' | 'new' | 'removed' | 'unclear', email?: string, erased?: true, removedAt?: string | null };
export type Holder = { User: Id, From: DateText, To?: DateText | null };
export type Part = { Id: Id, Name?: string | null, Under?: Id | null };
export type Position = { Id: Id, Part: Id, Title?: string | null, Holders?: Holder[] };
export type LetIn = { Id: Id, User: Id, Part: Id, From: DateText, To?: DateText | null };
/** what a request asks for, in a waiting request and in the access record alike */
export type Asked = { Want?: string, Part?: Id, Position?: Id, Under?: Id | null, User?: Id, SameAs?: Id | null, From?: DateText, To?: DateText | null, AskedBy?: Id, AskedAt?: string };
/** what a request shows whoever decides, sent back with a yes just as it came */
export type Shows = { opens: Id[], to: Id[], who: 'user' | 'removed' | 'new' | 'sameAs' | null, person: Id | null, removedAt: string | null, users: number | null };
export type Request = Asked & { Id: Id, may?: 'yes' | 'alone' | 'no', shows?: Shows };
/** who opens a part, each once, and which way */
export type Openers = { part: Id, people: { id: Id, how: 'inCharge' | 'above' | 'letIn' }[] };
type Went = { Holders?: { Position: Id, User?: Id }[], LetIns?: LetIn[], Requests?: Asked[] };
export type RecordEntry = Asked & Went & { At?: string, By?: Id, What?: string, Alone?: boolean, WayBack?: boolean, Behind?: boolean, NewPerson?: boolean, Back?: boolean, LetIn?: Id, Title?: string | null, Name?: string | null, Positions?: { Position: Id, Title?: string | null }[] };
/** what the center was moved over with, in as many entries as it took: who has access, who is in charge, who is let in, and who opens something no more (docs/engineering/access-move.md) */
type MovedEntry = { Parts?: { Id: Id, Under?: Id | null }[], Users?: { Id: Id, Super?: boolean }[], Positions?: { Part: Id, Holders?: { User: Id }[] }[], LetIns?: { User: Id, Part: Id }[], LeftOut?: { User: Id, Parts?: Id[] }[] };
/** one thing the center's move left to do in the part's own place */
export type MoveLeft = { What: string, Location?: Id, User?: Id, Group?: string | null };
type User = { Id: Id, Person?: Id, Super?: boolean, Removed?: boolean };
type Left = { sets?: boolean, shares?: boolean, group?: boolean, reads?: string[], on?: boolean };
/** what only the page in Salesforce says; what is said of it is c/kvellPart's to say */
export type More = { from: number | null, seesAll?: { count: number, people: { id?: Id, name: string | null }[] }, seenPast?: { people: number, most: { id?: Id, name: string | null, count: number, first: string[] }[] } | null, left?: Record<Id, Left>, sharesAt?: string | null, moveLeft?: MoveLeft[] };
/** the page (`zone`, the time zone its day and times are on): `users`, `letIns`, `record`, `pointOut` and `toSee` only for a super admin */
export type PeoplePage = { ok: true, me: Id, day: DateText | null, zone?: string | null, parts: Part[], positions: Position[], requests: Request[], people: Person[], openers?: Openers[], users?: User[], letIns?: LetIn[], record?: (RecordEntry | null)[], pointOut?: number[], toSee?: number[], salesforce?: More };

// ---------- what the screen shows ----------

export type Line = { id: string, name: string, text: string };
export type PartRow = { id: Id, level: number, name: string, above: string, positions: { id: Id, title: string, names: string, isEmpty: boolean, holders: Line[] }[], note: string };
export type OpenersCard = { id: Id, title: string, titleId: string, people: Line[] };
export type Waiting = { id: Id, title: string, line: string, isMine: boolean, canWithdraw: boolean, tag: string };
export type UserRow = Line & { canRemove: boolean };
/** someone removed whose name can be taken out, by every sign-in of theirs; `isAgain`, once more, since Kvell knows it again */
export type RemovedRow = Line & { ids: Id[], isAgain: boolean };
export type Fact = { key: string, name: string, text: string, isEmpty?: boolean };
export type Decision = { id: Id, title: string, facts: Fact[], notes: string[], canApprove: boolean, why: string, first: string, yes: Record<string, unknown> };
export type Removal = { id: Id, name: string, first: string, now: string[], stays: string[] };
/** what to take away, as the door is asked for it: a person altogether, one position or one let-in of theirs, one's own super admin, or the name of someone removed */
export type Taking = { do: 'remove', user: Id } | { do: 'eraseName', user: Id } | { do: 'end', position: Id, user: Id } | { do: 'end', letIn: Id } | { do: 'stepDown' };
/** what is shown before a yes to it: the question, what it does and leaves, its button, what is said once it is done, and, where it is the access of whoever is signed in, the parts it closes to them */
export type Take = { title: string, now: string[], stays: string[], yes: string, done: string, own?: Id[] };
export type Choice = { id: Id, name: string, standing: Person['standing'] };
export type Place = { id: Id, name: string, positions: { id: Id, label: string }[] };
/** what was done from the account and waits to be seen: `to`, the newest place, which saying so names; `canSay`, whether whoever is signed in may */
export type ToSee = { rows: EntryRow[], older: number, to: number, canSay: boolean };
export type EntryRow = { key: string, head: string, line: string, details: string[], isAlone: boolean };

const NAMELESS = 'Someone with no name here';
const ERASED = 'an erased person';
const LATE_AFTER = 3 * 3600000; // as the page says of Salesforce's own check, which runs each hour

export type MoveStep = { key: string, title: string, lines: string[], byHand: boolean };
/**
 * What a move left to do, in the part's own words. The last matching ends by itself once the rest is done, so it is said only when it is all there is.
 * "Check again" is named only where every step is by hand: with anything else left, the button there is another.
 */
export function moveSteps(left: MoveLeft[], nameOf: (id: Id) => string, placeOf: (id: Id) => string, page: unknown): MoveStep[] {
    const others = left.filter((l) => l.What !== 'matching');
    const own = PART.move(page);
    if (!own) return [];
    const steps = (others.length ? others : left).map((l, i) => ({ key: `${l.What} ${l.Location ?? l.User ?? ''} ${i}`, ...own.left({ What: l.What, name: l.User ? nameOf(l.User) : 'Someone', place: l.Location ? placeOf(l.Location) : 'A location', group: l.Group ?? '' }) }));
    return steps.every((s) => s.byHand) ? steps.map((s) => ({ ...s, lines: s.lines.map((line, i) => (i === s.lines.length - 1 ? `${line} Then press "Check again".` : line)) })) : steps;
}

/** "Camp", "Camp and Fitness", "Camp, Fitness and Seniors". */
export function listed(names: string[]): string {
    return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
/** An instant as the day and the time on a zone's clock; null when it isn't one. */
export function onClock(instant: string | null | undefined, zone: string | null | undefined): { date: DateText, time: string } | null {
    const when = new Date(instant ?? '');
    if (Number.isNaN(when.getTime())) return null;
    const ask = (timeZone: string | undefined) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(when);
    let found: Intl.DateTimeFormatPart[];
    try {
        found = ask(zone || undefined);
    } catch {
        found = ask(undefined); // a zone the browser doesn't know: its own
    }
    const of = (type: string) => found.find((p) => p.type === type)?.value ?? '';
    return { date: `${of('year')}-${of('month')}-${of('day')}`, time: `${of('hour')}:${of('minute')}` };
}
const records = <T>(list: (T | null)[] | undefined): T[] => (Array.isArray(list) ? list.filter((e): e is T => Boolean(e) && typeof e === 'object') : []);
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** Text that may begin with an erased person, as a sentence or a line begins. */
const begun = (text: string): string => (text.startsWith(ERASED) ? capital(text) : text);

/**
 * People and access in words (docs/engineering/access-door.md has what the door gives): every list and sentence of the screen, worked
 * out from the page the door gave and nothing else, so nothing is shown that the door didn't say. A person comes first, in a name two people
 * never share: with their email when the door gives one, as it does only where a name is shared. A part, a position or a person gone
 * since is said to be, never left out of a sentence or shown by its id. Someone whose name was taken out is "an erased person" on every line, whatever
 * name the door gives, but in the list to ask from (`choices`).
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export function peopleView(page: PeoplePage, { now = 0 }: { now?: number } = {}) {
    const day = page.day ?? '';
    const people = new Map(records(page.people).map((p) => [p.id, p]));
    const parts = new Map(records(page.parts).map((p) => [p.Id, p]));
    const positions = new Map(records(page.positions).map((p) => [p.Id, p]));
    const users = records(page.users);
    const letIns = records(page.letIns);
    const requests = records(page.requests);
    const entries = records(page.record);
    const isAll = Array.isArray(page.users); // a super admin's page
    const nameCounts = new Map<string, number>();
    for (const p of people.values()) if (p.name && !p.erased) nameCounts.set(p.name, (nameCounts.get(p.name) ?? 0) + 1);

    // What is gone since, by the name the access record kept.
    const goneParts = new Map(entries.filter((e) => e.What === 'removedPart').map((e) => [e.Part, e.Name]));
    const pastPositions = new Map<Id, { Part?: Id, Title?: string | null }>();
    for (const e of entries) {
        if (e.What === 'addedPosition' && e.Position) pastPositions.set(e.Position, { Part: e.Part, Title: e.Title });
        for (const p of records(e.Positions)) pastPositions.set(p.Position, { Part: e.Part, Title: p.Title });
    }

    // ---------- names ----------

    function nameOf(id: Id | null | undefined): string {
        const p = id ? people.get(id) : undefined;
        if (p?.erased) return erasedNames.get(personKey(p.id)) ?? ERASED;
        if (!p?.name) {
            // Let back in by another sign-in: the name of that one, since theirs of old is forgotten.
            const other = p && users.find((u) => u.Id !== p.id && u.Person !== undefined && u.Person === personOf(p.id) && people.get(u.Id)?.name);
            return other ? nameOf(other.Id) : NAMELESS;
        }
        if (p.email) return `${p.name} (${p.email})`;
        return (nameCounts.get(p.name) ?? 0) > 1 ? `${p.name} (one of ${nameCounts.get(p.name)} with this name)` : p.name;
    }
    /** What they are called in a sentence about them: their first name, when it is theirs alone here. */
    function firstOf(id: Id): string {
        const name = nameHere(id);
        if (!name) return 'they';
        const first = name.split(' ')[0];
        return [...people.values()].some((p) => p.id !== id && !p.erased && p.name?.split(' ')[0] === first) ? nameOf(id) : first;
    }
    /** The name to say of them, if any: none of someone whose name was taken out. */
    const nameHere = (id: Id): string | null => (people.get(id)?.erased ? null : people.get(id)?.name ?? null);
    const personOf = (id: Id | null | undefined) => users.find((u) => u.Id === id)?.Person;
    /** What tells two people apart: only a super admin's page says which sign-ins are one person's. */
    const personKey = (id: Id): Id => personOf(id) ?? id;
    /** Whether this is whoever is signed in, by any sign-in of theirs. */
    const isMe = (id: Id | null | undefined): boolean => Boolean(id) && (id === page.me || (personOf(id) !== undefined && personOf(id) === personOf(page.me)));
    const withYou = (id: Id): string => (id === page.me ? `${nameOf(id)} (you)` : isMe(id) ? `${nameOf(id)} (another sign-in of yours)` : nameOf(id));
    const partName = (id: Id | null | undefined): string => (id && (parts.get(id)?.Name || goneParts.get(id))) || 'a department that is gone';
    /** "Camp", or "Camp, as Department admin" where it has several. */
    function positionName(id: Id | undefined): string {
        const p = (id && (positions.get(id) ?? pastPositions.get(id))) || null;
        if (!p) return 'a position that is gone';
        const several = [...positions.values()].filter((x) => x.Part === p.Part).length > 1;
        return several && p.Title ? `${partName(p.Part)}, as ${p.Title}` : partName(p.Part);
    }

    // ---------- dates ----------

    const on = (date: DateText | null | undefined): string => (date ? `${monthDay(date)}${date.slice(0, 4) === day.slice(0, 4) ? '' : `, ${date.slice(0, 4)}`}` : '');
    /** An instant on the center's clock: its day, and its time when `withTime`. */
    function at(instant: string | null | undefined, withTime = false): string {
        const found = onClock(instant, page.zone);
        if (!found) return '';
        return withTime ? `${on(found.date)}, ${clock(found.time)}` : on(found.date);
    }
    /** Each erased person in words: apart from the others by the day they were removed, and by a number where that is the same. */
    const erasedNames = (() => {
        const days = new Map<Id, string>();
        for (const id of [...users.map((u) => u.Id), ...people.keys()]) if (people.get(id)?.erased) days.set(personKey(id), at(people.get(id)?.removedAt));
        return new Map([...days].map(([key, day]) => {
            const same = [...days.keys()].filter((k) => days.get(k) === day);
            const which = [day && `removed ${day}`, same.length > 1 ? `${same.indexOf(key) + 1} of ${same.length}${day ? ' that day' : ''}` : ''].filter(Boolean).join(', ');
            return [key, days.size > 1 && which ? `${ERASED} (${which})` : ERASED];
        }));
    })();
    const isOver = (h: { To?: DateText | null }) => Boolean(h.To && h.To < day);
    const isOn = (h: { From: DateText, To?: DateText | null }) => h.From <= day && !isOver(h);
    /** "from Jan 4, 2027 until Jun 30, 2027": what of it isn't simply so now. */
    const times = (h: { From: DateText, To?: DateText | null }): string => [h.From > day ? `from ${on(h.From)}` : '', h.To ? `until ${on(h.To)}` : ''].filter(Boolean).join(' ');
    const span = (h: { From: DateText, To?: DateText | null }): string => times(h) && `, ${times(h)}`;

    // ---------- who is in charge ----------

    const counts = (id: Id): boolean => people.get(id)?.standing === 'user';
    const holdersOf = (p: Position): Holder[] => records(p.Holders).filter((h) => !isOver(h));
    const isHeld = (p: Position): boolean => holdersOf(p).some((h) => isOn(h) && counts(h.User));
    /** The parts above this one, nearest first; it stops where the way up isn't clear. */
    function above(id: Id): Id[] {
        const found: Id[] = [];
        for (let next = parts.get(id)?.Under; next && parts.has(next) && next !== id && !found.includes(next); next = parts.get(next)?.Under) found.push(next);
        return found;
    }
    const holderText = (h: Holder): string => `${withYou(h.User)}${span(h)}${people.get(h.User)?.standing === 'off' ? ', sign-in turned off' : ''}`;
    /** Who is in charge there, one after another; set apart by more than a comma where one has dates of their own. */
    const holdersText = (p: Position): string => {
        const all = holdersOf(p).map(holderText);
        return all.join(all.some((t) => t.includes(',')) ? '; ' : ', ');
    };
    /** Each of them once, with all the times they have, since ending takes every one. */
    const holderLines = (p: Position): Line[] => [...new Set(holdersOf(p).map((h) => h.User))].map((user) => ({
        id: user, name: nameOf(user), text: holdersOf(p).filter((h) => h.User === user).map(holderText).join('; ')
    }));
    const of = (part: Id) => [...positions.values()].filter((p) => p.Part === part);

    /** Who else opens a part nobody is in charge of here. A super admin alone is told. */
    function stillOpenedBy(id: Id): string {
        const up = above(id);
        const held = up.flatMap(of).filter(isHeld).length;
        const by = new Set(letIns.filter((l) => (l.Part === id || up.includes(l.Part)) && isOn(l) && counts(l.User)).map((l) => l.User)).size;
        const ways = [held === 1 ? 'by a position above' : held ? 'by positions above' : '', by === 1 ? 'by one person let in by hand' : by ? `by ${by} people let in by hand` : ''].filter(Boolean);
        return ways.length ? `Still opened ${ways.join(', and ')}.` : 'Nobody opens it now.';
    }

    /** Every part, each under the one above it, in the door's order. */
    function tree(): PartRow[] {
        const rows: PartRow[] = [];
        const add = (p: Part, level: number) => {
            if (rows.some((r) => r.id === p.Id)) return;
            const here = of(p.Id).map((x) => ({ id: x.Id, title: x.Title || 'In charge', names: holdersText(x) || 'nobody', isEmpty: !isHeld(x), holders: holderLines(x) }));
            const isOpen = here.some((x) => !x.isEmpty);
            rows.push({ id: p.Id, level, name: p.Name || 'A department with no name', above: level && p.Under ? `Under ${partName(p.Under)}` : '', positions: here,
                note: [here.length ? '' : 'It has no position to be in charge of it.', isAll && !isOpen ? stillOpenedBy(p.Id) : ''].filter(Boolean).join(' ') });
            for (const child of parts.values()) if (child.Under === p.Id) add(child, level + 1);
        };
        for (const p of parts.values()) if (!p.Under || !parts.has(p.Under)) add(p, 0);
        for (const p of parts.values()) add(p, 0); // any left, whose way up only comes back to itself
        return rows;
    }

    /** Who can open each part whoever is signed in may ask for, in the door's order; a super admin's page has none. */
    function openers(): OpenersCard[] {
        return records(page.openers).map(({ part, people: all }) => {
            const name = parts.get(part)?.Name || 'a department with no name';
            const ways = { inCharge: `In charge of ${name}`, above: 'Through a position above', letIn: 'Let in by hand' };
            return { id: part, title: `Who can open ${name}`, titleId: `openers-${part}`, people: records(all).map((p) => ({ id: p.id, name: withYou(p.id), text: ways[p.how] })) };
        });
    }

    const letInRows = (): Line[] => letIns.filter((l) => !isOver(l)).map((l) => ({ id: l.Id, name: withYou(l.User), text: `${partName(l.Part)}${span(l)}${people.get(l.User)?.standing === 'off' ? ', sign-in turned off' : ''}` }));

    // ---------- the people ----------

    const placesOf = (ids: Set<Id>) => [...positions.values()].filter((p) => holdersOf(p).some((h) => ids.has(h.User)));
    /** Each time one sign-in holds a position, now or from a day to come. */
    const holdingsOf = (id: Id | undefined) => [...positions.values()].flatMap((p) => holdersOf(p).filter((h) => h.User === id).map((h) => ({ p, h })));
    /** "Camp and Fitness": what they are in charge of today, never what only begins later. */
    const inChargeNow = (id: Id | undefined): string => listed(holdingsOf(id).filter(({ h }) => isOn(h)).map(({ p }) => positionName(p.Id)));
    /** The one part everything else is under, when there is one: whoever holds it is said by their title. */
    const top = (() => {
        const tops = [...parts.values()].filter((p) => !p.Under);
        return tops.length === 1 && [...parts.values()].some((p) => p.Under === tops[0].Id) ? tops[0].Id : null;
    })();
    const isSuper = (id: Id) => users.some((u) => u.Id === id && u.Super === true && u.Removed !== true);
    /** Every sign-in of the person this id is one of, itself first. */
    function signInsOf(id: Id): Id[] {
        const person = personOf(id);
        return [id, ...users.filter((u) => u.Id !== id && person !== undefined && u.Person === person && u.Removed !== true).map((u) => u.Id)];
    }
    /** "Early childhood, and let in to After school": what one sign-in has, each thing that hasn't begun apart from the rest, with its dates. */
    function hasText(id: Id): string {
        const named = (p: Position) => (p.Part === top && p.Title ? p.Title : positionName(p.Id));
        const held = holdingsOf(id);
        const inTo = letIns.filter((l) => l.User === id && !isOver(l));
        const now = [listed(held.filter(({ h }) => isOn(h)).map(({ p }) => named(p))), listed(inTo.filter(isOn).map((l) => partName(l.Part)))];
        return capital([
            isSuper(id) ? 'super admin' : '', now[0], ...held.filter(({ h }) => !isOn(h)).map(({ p, h }) => `${named(p)} ${times(h)}`),
            now[1] && `let in to ${now[1]}`, ...inTo.filter((l) => !isOn(l)).map((l) => `let in to ${partName(l.Part)} ${times(l)}`)
        ].filter(Boolean).join(', and '));
    }
    function superAdmins(): Line[] {
        return users.filter((u) => isSuper(u.Id)).map((u) => {
            const held = holdingsOf(u.Id).map(({ p, h }) => `${p.Title || 'In charge'}, ${partName(p.Part)}${isOn(h) ? '' : span(h)}`);
            const off = people.get(u.Id)?.standing === 'off' ? ' Their sign-in is turned off.' : '';
            return { id: u.Id, name: withYou(u.Id), text: `Runs access. ${held.length ? `Also holds a position: ${held.join('; ')}.` : 'Holds no position.'}${off}` };
        });
    }
    /** Everyone let in to Kvell, by name. Someone who only signs in isn't here: Kvell opens nothing to them. */
    function everyone(): UserRow[] {
        return [...people.values()].filter((p) => ['user', 'off', 'unclear'].includes(p.standing)).map((p) => {
            const others = signInsOf(p.id).slice(1).map(nameOf);
            const has = p.standing === 'unclear' ? "Kvell can't read what they have, so nothing opens to them. Whoever looks after your Kvell can put it right." : hasText(p.id) || 'Opens nothing';
            return { id: p.id, name: withYou(p.id), canRemove: p.standing !== 'unclear' && !isMe(p.id),
                text: [has, p.standing === 'off' ? 'their sign-in is turned off' : '', others.length ? `also signs in as ${listed(others)}` : ''].filter(Boolean).join('; ') };
        }).sort((a, b) => a.name.localeCompare(b.name));
    }
    /** Those removed of whom something is still left outside Kvell's own records. */
    function leftBehind(): (Line & { lines: string[], canTry: boolean })[] {
        return Object.entries(page.salesforce?.left ?? {}).map(([id, what]) => ({ id, name: begun(nameOf(id)), text: '', lines: PART.people.left(what), canTry: Boolean(what.sets || what.shares) }));
    }

    /** Everyone removed by every sign-in they have, whose name Kvell knows: it can be taken out, or taken out again. */
    function removedPeople(): RemovedRow[] {
        const signIns = new Map<Id, User[]>();
        for (const u of users) if (u.Person) signIns.set(u.Person, [...signIns.get(u.Person) ?? [], u]);
        return [...signIns.values()].filter((all) => all.every((u) => u.Removed === true)).flatMap((all) => {
            const ids = all.map((u) => u.Id);
            const named = ids.filter((id) => people.get(id)?.name);
            if (!named.length) return [];
            const isAgain = ids.some((id) => people.get(id)?.erased);
            const removed = at(entries.filter((e) => e.What === 'removed' && ids.includes(e.User as Id)).pop()?.At);
            return [{
                id: named[0], ids, name: begun(nameOf(named[0])), isAgain,
                text: isAgain ? 'Kvell knows their name again, as they can sign in. It can be taken out again.'
                    : [removed ? `Removed ${removed}` : 'Removed', named.length > 1 ? `also signed in as ${listed(named.slice(1).map(nameOf))}` : ''].filter(Boolean).join('; ')
            }];
        }).sort((a, b) => a.name.localeCompare(b.name));
    }

    // ---------- requests ----------

    /** "in charge of Camp", "let in to Camp", "made a super admin". */
    function wanted(r: Asked): string {
        if (r.Want === 'super') return 'made a super admin';
        if (r.Want === 'letIn') return `let in to ${partName(r.Part)}`;
        if (r.Want === 'hold') return `in charge of ${positionName(r.Position)}`;
        return r.Under ? `moved under ${partName(r.Under)}` : 'moved out from under anything';
    }
    const subject = (r: Asked): string => (r.Want === 'place' ? partName(r.Part) : nameOf(r.User));
    const isAboutMe = (r: Request): boolean => r.Want !== 'place' && (isMe(r.User) || isMe(r.SameAs));
    /** May `no` for whoever is signed in be because it is theirs: they asked, or it is for them. */
    const isMine = (r: Request): boolean => isAboutMe(r) || isMe(r.AskedBy);
    const isSame = (a: Id, b: Id | null | undefined): boolean => a === b || (personOf(a) !== undefined && personOf(a) === personOf(b));
    /** The super admins besides whoever is signed in, each a user who counts. */
    const otherSupers = users.filter((u) => isSuper(u.Id) && counts(u.Id) && !isMe(u.Id)).map((u) => u.Id);
    /** Whether one of them could decide it: one who didn't ask for it, and to whom it gives nothing. */
    const isAnothers = (r: Request): boolean => isMine(r) && otherSupers.some((id) => ![r.AskedBy, ...(r.Want === 'place' ? r.shows?.to ?? [] : [r.User, r.SameAs])].some((x) => isSame(id, x)));

    function waiting(): Waiting[] {
        return requests.map((r) => ({
            id: r.Id,
            title: begun(`${isAboutMe(r) ? 'You' : subject(r)}: ${wanted(r)}`),
            line: `${r.AskedBy === page.me ? `You asked${isAll ? ',' : ' on'}` : `Asked by ${nameOf(r.AskedBy)},`} ${at(r.AskedAt)}`,
            isMine: r.may === 'no' && isAnothers(r),
            canWithdraw: r.AskedBy === page.me && r.may !== 'alone',
            tag: !isAll ? 'Waiting' : r.may !== 'no' ? '' : isAnothers(r) ? 'Another super admin decides' : "Can't be approved now"
        }));
    }

    /** One request, everything a yes would do and to whom, and the yes itself: it says back what is shown, as it came. */
    function decision(id: Id): Decision | null {
        const r = requests.find((x) => x.Id === id);
        if (!r) return null;
        const shows: Shows = r.shows ?? { opens: [], to: [], who: null, person: null, removedAt: null, users: null };
        const facts: Fact[] = [];
        const fact = (name: string, text: string, isEmpty = false) => facts.push({ key: name, name, text, isEmpty });
        const asker = inChargeNow(r.AskedBy);
        const says = r.AskedBy === page.me ? 'You say' : begun(`${nameOf(r.AskedBy)} says`);
        fact('Asked by', [begun(nameOf(r.AskedBy)), asker ? `in charge of ${asker}` : isSuper(r.AskedBy as Id) ? 'super admin' : '', at(r.AskedAt)].filter(Boolean).join(', '));
        const opens = shows.opens.map(partName);
        const first = r.User ? firstOf(r.User) : '';
        if (r.Want === 'place') {
            const now = parts.get(r.Part as Id)?.Under;
            fact('Department', partName(r.Part));
            fact('Now under', now ? partName(now) : 'Nothing');
            fact('Would go under', r.Under ? partName(r.Under) : 'Nothing');
            fact('It would open', listed(opens));
            fact('To', shows.to.length ? shows.to.map(withYou).join('; ') : 'Nobody new');
        } else {
            fact('For', begun(nameOf(r.User)));
            if (shows.who === 'new') fact('Who that is', `${says} this is someone new, not another sign-in of someone already here. Kvell can't tell, so please check. It has ${shows.users === 1 ? 'one sign-in' : `${shows.users} sign-ins`}, with those of people removed before.`);
            if (shows.who === 'sameAs') fact('Who that is', `${says} this is the same person as ${nameOf(shows.person)}. Kvell can't tell, so please check.`);
            if (shows.removedAt) fact('Removed before', `${at(shows.removedAt)}. A yes lets them back in.`);
            else if (shows.who === 'removed') fact('Removed before', 'Yes. A yes lets them back in.');
            if ([r.User, r.SameAs].some((x) => x && people.get(x)?.erased)) fact('Name taken out', 'Yes. A yes puts it back, on the old lines of the access record too.');
            if (r.Want === 'super') fact(`${capital(first)} could then`, 'Decide who has access, remove people and see the access record. It opens no department.');
            else {
                fact('Starts', on(r.From));
                fact('Ends', r.To ? on(r.To) : 'No end date');
                fact(`${capital(first)} could then`, opens.length ? `Open ${listed(opens)} and plan in ${opens.length > 1 ? 'them' : 'it'}` : 'Open nothing, as things are now');
                const part = r.Want === 'hold' ? positions.get(r.Position as Id)?.Part : r.Part;
                const here = part ? (r.Want === 'hold' ? of(part).filter((p) => p.Id === r.Position) : of(part)) : [];
                const names = here.map(holdersText).filter(Boolean).join('; ');
                fact('In charge now', names, !here.some(isHeld));
            }
        }
        const said = shows.who === 'new' || shows.who === 'sameAs' ? { sameAs: r.SameAs ?? null } : {};
        return {
            id, title: begun(`${isAboutMe(r) ? 'You' : subject(r)}: ${wanted(r)}`), facts, first,
            notes: r.may === 'alone' ? ['You are the only super admin, so you decide alone. The access record marks it "one super admin".'] : [],
            canApprove: r.may === 'yes' || r.may === 'alone',
            why: r.may !== 'no' ? '' : isMine(r) && otherSupers.length ? "You can't approve a request of your own, and no other super admin could approve this one as things are now. You can refuse it." : "This can't be approved as things are now: who may ask, or what it is about, has changed. You can refuse it.",
            yes: { do: 'decide', request: id, yes: true, ...said, shows: r.shows }
        };
    }

    // ---------- removing ----------

    /** That `who` is no longer in charge there, and who is then; `isTheirs`, the sign-ins that go. */
    function outOfCharge(who: string, x: Position, isTheirs: (id: Id) => boolean): string {
        const all = holdersOf(x);
        const theirs = all.filter((h) => isTheirs(h.User));
        const others = all.filter((h) => !isTheirs(h.User) && counts(h.User));
        const stay = [...new Set(others.filter(isOn).map((h) => nameOf(h.User)))];
        const then = stay.length ? `${listed(stay)} ${stay.length > 1 ? 'stay' : 'stays'}.` : theirs.some(isOn) ? 'Nobody else is in charge there, so it will be empty.' : 'Nobody is in charge there now.';
        return [
            `Takes ${who} out of charge of ${positionName(x.Id)}${theirs.length === 1 ? span(theirs[0]) : ''}.`, then,
            ...(stay.length ? [] : others.map((h) => `${nameOf(h.User)} is in charge ${times(h)}.`)) // none is on today, so each has a first day to come
        ].join(' ');
    }

    function removal(id: Id): Removal | null {
        const p = people.get(id);
        if (!p) return null;
        const first = firstOf(id);
        const ids = signInsOf(id);
        const theirs = new Set(ids);
        const who = p.name ? first : 'them';
        const now = [`Refuses ${who} from their next click${ids.length > 1 ? `, by each of their ${ids.length} sign-ins: ${ids.map(nameOf).join(', ')}` : ''}.`];
        if (ids.some(isSuper)) now.push('Stops them being a super admin.');
        for (const x of placesOf(theirs)) now.push(outOfCharge(who, x, (user) => theirs.has(user)));
        for (const l of letIns) if (theirs.has(l.User) && !isOver(l)) now.push(`Ends the let-in to ${partName(l.Part)}.`);
        for (const r of requests) {
            if (theirs.has(r.User as Id) || theirs.has(r.SameAs as Id)) now.push(`Closes the waiting request: ${nameOf(r.User)}, ${wanted(r)}.`);
            else if (theirs.has(r.AskedBy as Id)) now.push(`Closes the request they asked for: ${subject(r)}, ${wanted(r)}.`);
        }
        return { id, name: nameOf(id), first: who, now: [...new Set(now), ...PART.people.removing(who)], stays: ['The history.', 'Their job, if they have one here. Their department ends it.'] };
    }

    /** The parts a sign-in opens today, but for `left` out: one position's holding of theirs, or one let-in; `isAsk`, only those they may ask for others to get in to. */
    function opensNow(user: Id, left?: Position | LetIn, isAsk = false): Set<Id> {
        const from = new Set([
            ...[...positions.values()].filter((p) => p !== left && holdersOf(p).some((h) => h.User === user && isOn(h))).map((p) => p.Part),
            ...letIns.filter((l) => !isAsk && l !== left && l.User === user && isOn(l)).map((l) => l.Part)
        ]);
        return new Set(counts(user) ? [...parts.keys()].filter((id) => [id, ...above(id)].some((x) => from.has(x))) : []);
    }

    /** One position or one let-in taken from someone, and nothing else of theirs; null once it isn't there. */
    function ending(t: Taking & { do: 'end' }): Take | null {
        const letIn = 'letIn' in t ? letIns.find((l) => l.Id === t.letIn && !isOver(l)) : undefined;
        const position = 'position' in t ? positions.get(t.position) : undefined;
        const left = letIn ?? position;
        const user = letIn ? letIn.User : 'user' in t ? t.user : '';
        const held = position ? holdersOf(position).filter((h) => h.User === user) : [];
        if (!left || (position && !held.length)) return null;
        const mine = user === page.me;
        const hasName = Boolean(people.get(user)?.name);
        const who = mine ? 'you' : hasName ? firstOf(user) : 'them';
        const Who = mine ? 'You' : hasName ? firstOf(user) : 'They';
        const they = mine ? 'you' : 'they';
        const place = position ? positionName(position.Id) : partName(left.Part);
        const now = letIn ? [`Stops letting ${who} in to ${place}${span(letIn)}.`] : [outOfCharge(who, position as Position, (id) => id === user)]; // one or the other is there (the cast)
        if (held.length > 1) now.push(`Takes away each time ${they} have there: ${held.map((h) => times(h) || 'now, with no end date').join('; ')}.`);

        // What that sign-in opens without it, and what the same person opens by another of theirs.
        const after = opensNow(user, left);
        const byOthers = new Set(signInsOf(user).slice(1).flatMap((id) => [...opensNow(id)]));
        const gone = [...opensNow(user)].filter((id) => !after.has(id));
        const lost = gone.filter((id) => !byOthers.has(id));
        const elsewhere = gone.filter((id) => byOthers.has(id));
        const kept = [...after].filter((id) => [id, ...above(id)].includes(left.Part));
        if (lost.length) now.push(`${Who} can no longer open ${listed(lost.map(partName))}.`);
        if (position && !isSuper(user)) {
            const asks = opensNow(user, left, true);
            const asksByOthers = new Set(signInsOf(user).slice(1).flatMap((id) => [...opensNow(id, undefined, true)]));
            const asked = opensNow(user, undefined, true); // a request is judged by the sign-in that made it
            const noAsk = new Set([...asked].filter((id) => !asks.has(id) && !asksByOthers.has(id)));
            if (noAsk.size) now.push(`${Who} can no longer ask for others to get in there.`);
            for (const r of requests) {
                const about = [r.Want === 'hold' ? positions.get(r.Position as Id)?.Part : r.Part, r.Want === 'place' ? r.Under : null];
                if (r.AskedBy === user && r.Want !== 'super' && about.some((id) => id && asked.has(id) && !asks.has(id))) now.push(`Leaves a request ${they} made that can then only be refused: ${subject(r)}, ${wanted(r)}.`);
            }
        }
        return {
            title: position ? `Take ${mine ? 'yourself' : withYou(user)} out of charge of ${place}?` : `Stop letting ${mine ? 'yourself' : withYou(user)} in to ${place}?`,
            now,
            stays: [
                ...(kept.length ? [`${Who} can still open ${listed(kept.map(partName))}, by something else ${they} have here.`] : []),
                ...(elsewhere.length ? [`${Who} can still open ${listed(elsewhere.map(partName))}, by another sign-in of ${mine ? 'yours' : 'theirs'}.`] : []),
                `Anything else ${they} have in Kvell.`, 'The history.'
            ],
            yes: 'End it',
            done: `Ended. ${mine ? 'You are' : `${withYou(user)} is`} no longer ${position ? 'in charge of' : 'let in to'} ${place}.`,
            ...(mine ? { own: gone } : {})
        };
    }

    /** Whether whoever is signed in may stop being a super admin: only while another one is left. */
    const canStepDown = isSuper(page.me) && otherSupers.length > 0;

    /** Stepping down, by every sign-in of whoever is signed in; what they are in charge of and let in to stays. */
    function steppingDown(): Take | null {
        if (!canStepDown) return null;
        const ids = signInsOf(page.me);
        const mine = new Set(ids);
        const now = [
            `Stops you being a super admin${ids.length > 1 ? `, by each of your ${ids.length} sign-ins: ${ids.map(nameOf).join(', ')}` : ''}. You can no longer decide who has access, remove people or see the access record.`,
            ...requests.filter((r) => r.Want === 'super' && [r.AskedBy, r.User, r.SameAs].some((id) => mine.has(id as Id))).map((r) => `Closes the waiting request: ${nameOf(r.User)}, ${wanted(r)}.`)
        ];
        const held = ids.filter(counts).flatMap((id) => holdingsOf(id)); // a sign-in turned off opens nothing
        const inTo = letIns.filter((l) => mine.has(l.User) && counts(l.User) && !isOver(l));
        const heldNow = [...new Set(held.filter(({ h }) => isOn(h)).map(({ p }) => positionName(p.Id)))];
        const inNow = [...new Set(inTo.filter(isOn).map((l) => partName(l.Part)))];
        const later = [
            ...held.filter(({ h }) => !isOn(h)).map(({ p, h }) => `You are in charge of ${positionName(p.Id)} ${times(h)}.`),
            ...inTo.filter((l) => !isOn(l)).map((l) => `You are let in to ${partName(l.Part)} ${times(l)}.`)
        ];
        if (!heldNow.length && !inNow.length) now.push(later.length ? 'Kvell then opens nothing to you until what you have begins.' : 'Kvell then opens nothing to you, as you are in charge of no department and let in to none.');
        return {
            title: 'Step down as a super admin?',
            now: [...now, "You can't undo it yourself: a super admin would have to ask for you again."],
            stays: [heldNow.length ? `You stay in charge of ${listed(heldNow)}.` : '', inNow.length ? `You stay let in to ${listed(inNow)}.` : '', ...later, 'The history.'].filter(Boolean),
            yes: 'Step down',
            done: 'You are no longer a super admin.',
            own: [] // no department opened by it
        };
    }

    /** The name of someone removed, taken out: what then says "an erased person", and what still names them. */
    function takingNameOut(id: Id): Take | null {
        const row = removedPeople().find((p) => p.ids.includes(id));
        if (!row) return null;
        const known = row.ids.filter((x) => nameHere(x));
        return {
            title: row.isAgain ? 'Take their name out again?' : `Take ${row.name}'s name out?`,
            now: [
                `Says "${ERASED}" in place of their name everywhere on People and access, in the old lines of the access record too${known.length > 1 ? `, for each of their ${known.length} sign-ins: ${known.map(nameOf).join(', ')}` : ''}.`,
                ...PART.people.nameOut,
                "You can't undo it. Their name comes back only if they are let in again."
            ],
            stays: [
                "The history of each department: it still says who made each past change.", "The messages they sent: each still says who sent it.",
                `Their job's record, if they have one here. You can erase it under "Erase a person's details" on this page.`,
                ...PART.people.nameStays, 'Kvell files already saved.'
            ],
            yes: row.isAgain ? 'Take it out again' : 'Take their name out',
            done: `Taken out. Kvell now says "${ERASED}" in place of their name.`
        };
    }

    /** What is about to be taken away, whole, before a yes to it; null when it is there no more. */
    function taking(t: Taking): Take | null {
        if (t.do === 'end') return ending(t);
        if (t.do === 'stepDown') return steppingDown();
        if (t.do === 'eraseName') return takingNameOut(t.user);
        const it = people.get(t.user)?.standing === 'removed' ? null : removal(t.user);
        return it && { title: `Remove ${it.name}?`, now: it.now, stays: it.stays, yes: `Remove ${it.first}`, done: `${it.name} is removed.` };
    }

    /** What of someone removed is still there outside Kvell, where the page doesn't look it up. */
    const staysOf = (id: Id): string[] => (page.salesforce ? [] : PART.people.stays(nameHere(id) ? firstOf(id) : NAMELESS));

    // ---------- the access record ----------

    function wentWords(e: RecordEntry): string[] {
        return [
            ...records(e.Holders).map((h) => `${h.User ? `${nameOf(h.User)} was` : 'Was'} in charge of ${positionName(h.Position)}`),
            ...records(e.LetIns).map((l) => `${l.User && l.User !== e.User ? `${nameOf(l.User)} was` : 'Was'} let in to ${partName(l.Part)}`),
            ...records(e.Requests).map((r) => `Closed the request: ${subject(r)}, ${wanted(r)}`)
        ];
    }
    /** What a center was moved over with, one line for each kind of thing. */
    function movedWords(e: MovedEntry): string[] {
        const names = (ids: Id[]) => listed(ids.map((id) => nameOf(id)));
        const supers = records(e.Users).filter((u) => u.Super).map((u) => u.Id);
        const lets = new Map<Id, Id[]>();
        const whole = records(e.Parts).find((p) => !p.Under)?.Id; // its name may be its one location's too
        for (const l of records(e.LetIns)) lets.set(l.Part, [...(lets.get(l.Part) ?? []), l.User]);
        return [
            supers.length ? `Super admins: ${names(supers)}` : '',
            ...records(e.Positions).filter((p) => p.Holders?.length).map((p) => `In charge of ${p.Part === whole ? 'the whole center' : partName(p.Part)}: ${names((p.Holders ?? []).map((h) => h.User))}`),
            ...[...lets].map(([part, ids]) => `Let in to ${partName(part)}: ${names(ids)}`),
            ...records(e.LeftOut).map((l) => `${nameOf(l.User)} no longer opens ${listed((l.Parts ?? []).map((p) => partName(p)))}`)
        ].filter(Boolean);
    }
    /** An entry in words: what it is about, then who did what, and when. */
    function entryRow(e: RecordEntry | null, key: string): EntryRow {
        if (!e || typeof e !== 'object') return { key, head: "An entry Kvell can't read", line: '', details: [], isAlone: false };
        const by = nameOf(e.By);
        const when = at(e.At, true);
        const own = PART.move(page);
        const about = `${subject(e)} ${wanted(e)}`;
        const row = (head: string, did: string, details: string[] = []): EntryRow => ({ key, head: begun(head), line: [begun(did), when].filter(Boolean).join(' · '), details: [...details, ...wentWords(e)].map(begun), isAlone: e.Alone === true });
        const dates = e.From ? [`${on(e.From)}${e.To ? ` until ${on(e.To)}` : ', no end date'}`] : [];
        const askedBy = e.AskedBy && e.AskedBy !== e.By ? (people.get(e.AskedBy)?.erased ? `The request of ${nameOf(e.AskedBy)}` : `${nameOf(e.AskedBy)}'s request`) : 'Own request';
        switch (e.What) {
            case 'asked': return row(about, `${by} asked`, dates);
            case 'approved': return row(about, e.AskedBy === e.By ? `${by} asked and approved` : `${by} approved, ${nameOf(e.AskedBy)} asked`, [...dates, ...(e.NewPerson ? ['Someone new to Kvell'] : []), ...(e.Back ? ['Let back in after being removed'] : []), ...(e.SameAs ? [`The same person as ${nameOf(e.SameAs)}`] : [])]);
            case 'refused': return row(`${askedBy}: ${about.replace(NAMELESS, 'someone with no name here')}`, `${by} refused`, dates);
            case 'withdrew': return row(`${askedBy}: ${about.replace(NAMELESS, 'someone with no name here')}`, `${by} withdrew it`, dates);
            case 'ended': return row(e.LetIn ? `${nameOf(e.User)} no longer let in to ${partName(e.Part)}` : `${nameOf(e.User)} no longer in charge of ${positionName(e.Position)}`, `${by} ended it`);
            case 'removed': return row(nameOf(e.User), `${by} removed them`);
            case 'erasedName': return row(nameOf(e.User), `${by} took their name out`);
            case 'steppedDown': return row(`${by} no longer a super admin`, `${by} stepped down`);
            case 'addedPosition': return row(`A new position at ${partName(e.Part)}: ${e.Title || 'in charge'}`, `${by} added it`);
            case 'addedPart': return row(`${partName(e.Part)}, a new department`, `${by} added it, and it opens to them`);
            case 'removedPart': return row(`${e.Name || partName(e.Part)}, a department removed`, `${by} removed it`, records(e.Positions).map((p) => `Its position went: ${p.Title || 'in charge'}`));
            case 'moved': return { ...row('Moved to People and access', `${by} moved this center over`), details: movedWords(e as MovedEntry) }; // what the move wrote (the cast); its let-ins came, and didn't go
            case 'named': {
                if (!e.WayBack) return row(`${nameOf(e.User)}, the first super admin`, `${[by, own?.runs].filter(Boolean).join(', ')}, named them`);
                const how = [...(e.NewPerson ? ['Someone new to Kvell'] : []), ...(e.Back ? ['Let back in after being removed'] : [])];
                const head = `${nameOf(e.User)} made a super admin from the account`;
                return e.By ? row(head, `${[by, own?.runs].filter(Boolean).join(', ')}, named them`, how) : row(head, '', [own?.unnamed ?? '', ...how].filter(Boolean));
            }
            case 'putBack': return row("Who has access was put back from Kvell's own copy", `${[by, own?.runs].filter(Boolean).join(', ')}, put it back`, e.Behind ? ['The copy was behind, so nobody in it kept what they had. Ask for each of them again.'] : []);
            case 'triedToName': return row(own?.tried ?? 'Someone who runs the account tried to name a new super admin', 'Nobody was named');
            case 'seen': return row('What was done from the account was seen', `${by} said they have seen it`);
            default: return row('A change this version of Kvell has no words for', by);
        }
    }
    /** The record's newest `count`, newest first; `more` when there are others to show, held or not. */
    function record(count: number): { rows: EntryRow[], isMore: boolean, isAllHeld: boolean } {
        const all = page.record ?? [];
        const from = page.salesforce?.from ?? 0;
        const rows = all.map((e, i) => ({ e, key: String(from + i) })).reverse().slice(0, count).map(({ e, key }) => entryRow(e, key));
        return { rows, isMore: all.length > count || from > 0, isAllHeld: all.length <= count };
    }
    /** Every super admin made by one who decided alone: those in the entries held in words, and how many are in older ones. */
    function madeAlone(): { rows: EntryRow[], older: number } {
        const from = page.salesforce?.from ?? 0;
        const all = page.pointOut ?? [];
        const here = all.filter((i) => i >= from && page.record?.[i - from]);
        return { rows: here.map((i) => entryRow(page.record?.[i - from] ?? null, String(i))).reverse(), older: all.length - here.length };
    }

    /**
     * What was done from the account and waits for a super admin to say they have seen it; null when nothing does. `canSay` is as the door
     * decides it (isToSeeAbout in core/door/changeAccess.ts), where every entry is held here: false when any of it is about whoever is signed
     * in, by any sign-in of theirs, while there is a super admin none of it is about, one turned off for now too.
     */
    function toSee(): ToSee | null {
        const from = page.salesforce?.from ?? 0;
        const all = page.toSee ?? [];
        const to = all[all.length - 1];
        if (!isAll || to === undefined) return null;
        const here = all.flatMap((i) => (page.record?.[i - from] ? [{ i, e: page.record[i - from] as RecordEntry }] : [])); // there, as just asked (the cast)
        const named = new Set(here.flatMap(({ e }) => [e.User, e.By]));
        const about = new Set(users.filter((u) => named.has(u.Id)).map((u) => personKey(u.Id)));
        const isAnother = users.some((u) => isSuper(u.Id) && ['user', 'off'].includes(people.get(u.Id)?.standing ?? '') && !about.has(personKey(u.Id)));
        return { rows: here.map(({ i, e }) => entryRow(e, String(i))).reverse(), older: all.length - here.length, to, canSay: here.length < all.length || !about.has(personKey(page.me)) || !isAnother };
    }

    // ---------- asking ----------

    /** The parts whoever is signed in may ask for: on their own page all of them; a super admin those they are in charge of, those nobody is in charge of, or any when they are the only one. */
    function places(): Place[] {
        const supers = new Set(users.filter((u) => isSuper(u.Id) && counts(u.Id)).map((u) => u.Person ?? u.Id));
        const mayAsk = (id: Id) => {
            const over = [id, ...above(id)].flatMap(of).filter(isHeld);
            return !isAll || !over.length || supers.size === 1 || over.some((p) => holdersOf(p).some((h) => h.User === page.me && isOn(h)));
        };
        return tree().filter((p) => mayAsk(p.id)).map((p) => ({ id: p.id, name: p.name, positions: of(p.id).map((x) => ({ id: x.Id, label: `In charge of ${positionName(x.Id)}` })) }));
    }
    const choice = (p: Person): Choice => ({ id: p.id, name: withYou(p.id), standing: p.standing });
    const byName = (a: Choice, b: Choice) => a.name.localeCompare(b.name);
    /** Someone whose name was taken out, by the name they can be asked for by now that they can sign in again: the one place it is said. */
    const erasedChoice = (p: Person): Choice => ({ ...choice(p), name: [`${p.name}${p.email ? ` (${p.email})` : ''}`, p.removedAt ? `removed ${at(p.removedAt)}` : 'removed', 'name taken out'].join(', ') });
    /** Who can be asked for: everyone who can sign in, and anyone removed. */
    const choices = (): Choice[] => [...people.values()].filter((p) => ['user', 'new', 'removed'].includes(p.standing) && p.name).map((p) => (p.erased ? erasedChoice(p) : choice(p))).sort(byName);
    /** Who someone new may already be: everyone here, those removed or turned off or with no name too; an erased person once. */
    const alreadyHere = (): Choice[] => [...people.values()].filter((p) => ['user', 'off', 'removed'].includes(p.standing))
        .filter((p, i, all) => !p.erased || all.findIndex((x) => x.erased && personKey(x.id) === personKey(p.id)) === i)
        .map((p) => ({ ...choice(p), name: `${begun(withYou(p.id))}${p.standing === 'removed' ? ', removed' : ''}` })).sort(byName);

    /** What the page says of Salesforce, with an erased person said to be one. */
    const said = page.salesforce ?? null;
    const asErased = <T extends { id?: Id, name: string | null }>(p: T): T => (p.id && people.get(p.id)?.erased ? { ...p, name: nameOf(p.id) } : p);
    const more: More | null = said && {
        ...said, ...(said.seesAll ? { seesAll: { ...said.seesAll, people: said.seesAll.people.map(asErased) } } : {}), ...(said.seenPast ? { seenPast: { ...said.seenPast, most: said.seenPast.most.map(asErased) } } : {})
    };

    /** What the center's move left to do there, for a super admin; null when nothing is. */
    function moveUnfinished(): { title: string, steps: MoveStep[], isByHand: boolean } | null {
        const steps = moveSteps(said?.moveLeft ?? [], nameOf, (id) => partName(id), page);
        return isAll && steps.length ? { title: PART.move(page)?.unfinished ?? '', steps, isByHand: steps.every((s) => s.byHand) } : null;
    }

    const standingWords = isAll ? 'super admin' : inChargeNow(page.me) && `in charge of ${inChargeNow(page.me)}`;

    return {
        isAll,
        kind: `Signed in: ${[nameOf(page.me), standingWords].filter(Boolean).join(', ')}`,
        outside: PART.people.outside(more),
        /** Said when the check of who Salesforce shows a department is late; '' where there is none. */
        late: page.salesforce && !(now - Date.parse(page.salesforce.sharesAt ?? '') < LATE_AFTER) ? PART.people.late : '',
        moveUnfinished, nameOf, tree, openers, letInRows, superAdmins, everyone, leftBehind, removedPeople, waiting, decision, removal, taking, canStepDown, staysOf, record, madeAlone, toSee, places, choices, alreadyHere
    };
}
export type PeopleView = ReturnType<typeof peopleView>;
